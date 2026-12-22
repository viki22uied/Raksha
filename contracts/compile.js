// Compiles the contract to IdentityRegistry.json: npm run contract:compile
const fs = require('fs');
const path = require('path');
const solc = require('solc');

function compile() {
  const content = fs.readFileSync(path.join(__dirname, 'IdentityRegistry.sol'), 'utf8');
  const output = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: 'Solidity',
        sources: { 'IdentityRegistry.sol': { content } },
        settings: {
          evmVersion: 'paris',
          optimizer: { enabled: true, runs: 200 },
          outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
        },
      })
    )
  );
  const errors = (output.errors || []).filter((e) => e.severity === 'error');
  if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'));
  const contract = output.contracts['IdentityRegistry.sol'].IdentityRegistry;
  return { abi: contract.abi, bytecode: `0x${contract.evm.bytecode.object}` };
}

module.exports = { compile };

if (require.main === module) {
  fs.writeFileSync(path.join(__dirname, 'IdentityRegistry.json'), JSON.stringify(compile(), null, 2) + '\n');
}
