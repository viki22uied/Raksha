import crypto from 'crypto';
import { Types } from 'mongoose';
import { env } from '../config/env';
import { isIPFSConfigured } from '../config/ipfs';
import { isWeb3Configured } from '../config/web3';
import { IdentityDoc, IIdentityDoc } from '../models/IdentityDoc';
import { TouristProfile } from '../models/TouristProfile';
import { User } from '../models/User';
import { ipfsService } from './ipfs.service';
import { ethereumService } from './ethereum.service';
import { AppError } from '../middlewares/error.middleware';
import { IDENTITY_STATUS } from '../utils/constants';
import { decrypt, encrypt } from '../utils/encryption';
import { logger } from '../utils/logger';

const sha256 = (data: Buffer) => crypto.createHash('sha256').update(data).digest('hex');

class IdentityService {
  /**
   * Get the tourist's DID (Decentralized Identifier), or make one.
   * It is random, so it says nothing about the person when it is on chain.
   */
  async createIdentity(touristId: string): Promise<{ did: string }> {
    const profile = await TouristProfile.findOne({ userId: touristId });
    if (!profile) throw new AppError('Tourist not found', 404);
    if (profile.did) return { did: profile.did };

    const did = `did:raksha:${crypto.randomBytes(16).toString('hex')}`;
    // Only set it when it is still missing, in case two requests come together.
    await TouristProfile.updateOne({ userId: touristId, did: { $exists: false } }, { $set: { did } });
    const saved = await TouristProfile.findOne({ userId: touristId });
    logger.info(`Identity DID created for tourist ${touristId}`);
    return { did: saved!.did! };
  }

  /**
   * Save an identity document. The file goes to IPFS (encrypted) and its hash
   * goes to Ethereum. Each step that did not happen is marked as such.
   */
  async uploadDocument(
    touristId: string,
    documentType: string,
    file: Express.Multer.File
  ): Promise<IIdentityDoc> {
    const { did } = await this.createIdentity(touristId);
    const _id = new Types.ObjectId();
    const documentDid = `${did}#${_id}`;
    const contentHash = sha256(file.buffer);

    const [ipfs, anchor] = await Promise.allSettled([
      isIPFSConfigured()
        ? ipfsService.upload(encrypt(file.buffer, env.DOCUMENT_ENCRYPTION_KEY))
        : Promise.resolve(null),
      ethereumService.anchorHash(contentHash, documentDid),
    ]);
    if (ipfs.status === 'rejected') logger.error(ipfs.reason, 'IPFS upload failed');
    if (anchor.status === 'rejected') logger.error(anchor.reason, 'Ethereum anchoring failed');

    const stored = ipfs.status === 'fulfilled' ? ipfs.value : null;
    const anchored = anchor.status === 'fulfilled' ? anchor.value : null;
    const statusOf = (configured: boolean, result: unknown) =>
      !configured ? 'not_configured' : result ? 'done' : 'failed';

    const identityDoc = await IdentityDoc.create({
      _id,
      touristId: new Types.ObjectId(touristId),
      did: documentDid,
      documentType,
      originalFilename: file.originalname,
      mimeType: file.mimetype,
      fileSize: file.size,
      ipfsStatus: statusOf(isIPFSConfigured(), stored),
      ipfsCid: stored?.cid,
      ipfsUrl: stored?.url,
      anchorStatus: statusOf(isWeb3Configured(), anchored),
      ethereumTxHash: anchored?.txHash,
      ethereumBlockNumber: anchored?.blockNumber,
      contentHash,
      verificationStatus: IDENTITY_STATUS.PENDING,
    });

    logger.info(`Identity document uploaded: ${documentDid} (${documentType})`);
    return identityDoc;
  }

  /**
   * Get identity documents for a tourist.
   */
  async getDocuments(touristId: string): Promise<IIdentityDoc[]> {
    return IdentityDoc.find({ touristId: new Types.ObjectId(touristId) })
      .sort({ createdAt: -1 })
      .lean() as unknown as IIdentityDoc[];
  }

  private async findDocument(touristId: string, documentId: string): Promise<IIdentityDoc> {
    const doc = await IdentityDoc.findOne({ _id: documentId, touristId });
    if (!doc) throw new AppError('Identity document not found', 404);
    return doc;
  }

  /**
   * Read a file back from IPFS, open it, and check that it was not changed.
   */
  async getFile(touristId: string, documentId: string): Promise<{ doc: IIdentityDoc; data: Buffer }> {
    const doc = await this.findDocument(touristId, documentId);
    if (doc.ipfsStatus !== 'done' || !doc.ipfsCid) throw new AppError('This file was not stored', 404);

    const stored = await ipfsService.fetchByCid(doc.ipfsCid);
    let data: Buffer;
    try {
      data = decrypt(stored, env.DOCUMENT_ENCRYPTION_KEY);
    } catch {
      throw new AppError('The stored file is damaged or the encryption key changed', 409);
    }
    if (sha256(data) !== doc.contentHash) throw new AppError('The stored file was changed', 409);
    return { doc, data };
  }

  /**
   * Compare the saved hash with the one on Ethereum.
   */
  async getProof(touristId: string, documentId: string): Promise<Record<string, any>> {
    const doc = await this.findDocument(touristId, documentId);
    let onChainHash: string | null;
    try {
      onChainHash = await ethereumService.readAnchor(doc.did);
    } catch (error) {
      logger.error(error, 'Ethereum read failed');
      throw new AppError('Could not read from Ethereum', 502);
    }
    return {
      did: doc.did,
      contentHash: doc.contentHash,
      onChainHash,
      matches: onChainHash === doc.contentHash,
      ethereumTxHash: doc.ethereumTxHash,
    };
  }

  /**
   * Verify an identity document: the given one, or the oldest pending one.
   */
  async verifyDocument(
    touristId: string,
    verifiedBy: string,
    approved: boolean,
    rejectionReason?: string,
    documentId?: string
  ): Promise<IIdentityDoc> {
    const doc = await IdentityDoc.findOne({
      touristId: new Types.ObjectId(touristId),
      verificationStatus: IDENTITY_STATUS.PENDING,
      ...(documentId && { _id: documentId }),
    }).sort({ createdAt: 1 });

    if (!doc) {
      throw new AppError('No pending identity document found', 404);
    }

    doc.verificationStatus = approved ? IDENTITY_STATUS.VERIFIED : IDENTITY_STATUS.REJECTED;
    doc.verifiedAt = new Date();
    doc.verifiedBy = new Types.ObjectId(verifiedBy);
    if (!approved && rejectionReason) {
      doc.rejectionReason = rejectionReason;
    }
    await doc.save();

    logger.info(`Identity ${doc.did} ${approved ? 'verified' : 'rejected'} by ${verifiedBy}`);
    return doc;
  }

  /**
   * Get emergency packet for identity retrieval.
   */
  async getEmergencyPacket(touristId: string): Promise<Record<string, any>> {
    const [docs, profile, user] = await Promise.all([
      IdentityDoc.find({
        touristId: new Types.ObjectId(touristId),
        verificationStatus: IDENTITY_STATUS.VERIFIED,
      }).lean(),
      TouristProfile.findOne({ userId: touristId }).lean(),
      User.findById(touristId).lean(),
    ]);

    if (!user) {
      throw new AppError('Tourist not found', 404);
    }

    return {
      tourist: {
        name: user.name,
        email: user.email,
        phone: user.phone,
      },
      did: profile?.did,
      profile: profile
        ? {
            nationality: profile.nationality,
            passportNumber: profile.passportNumber,
            bloodGroup: profile.bloodGroup,
            emergencyContacts: profile.emergencyContacts,
            medicalNotes: profile.medicalNotes,
            allergies: profile.allergies,
          }
        : null,
      identityDocuments: docs.map((d) => ({
        id: d._id,
        did: d.did,
        documentType: d.documentType,
        verificationStatus: d.verificationStatus,
        ipfsCid: d.ipfsCid,
        ipfsUrl: d.ipfsUrl,
        ethereumTxHash: d.ethereumTxHash,
        contentHash: d.contentHash,
        verifiedAt: d.verifiedAt,
      })),
      lastKnownLocation: profile?.lastKnownLocation,
      retrievedAt: new Date(),
    };
  }
}

export const identityService = new IdentityService();
