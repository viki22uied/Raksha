// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Stores the SHA-256 hash of each identity document. No personal data goes on chain.
contract IdentityRegistry {
    address public immutable owner;
    mapping(bytes32 => bytes32) private anchors;

    event IdentityAnchored(string did, bytes32 hash);

    constructor() {
        owner = msg.sender;
    }

    /// A hash can be saved once and never changed.
    function anchorIdentity(string calldata did, bytes32 hash) external {
        require(msg.sender == owner, "Only owner");
        require(hash != bytes32(0), "Empty hash");
        bytes32 key = keccak256(bytes(did));
        require(anchors[key] == bytes32(0), "Already anchored");
        anchors[key] = hash;
        emit IdentityAnchored(did, hash);
    }

    function getAnchor(string calldata did) external view returns (bytes32) {
        return anchors[keccak256(bytes(did))];
    }
}
