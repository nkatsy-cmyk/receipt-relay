import fs from 'node:fs';
import solc from 'solc';
export function compile(name) {
  const file = name + '.sol';
  const content = fs.readFileSync(new URL('../contracts/' + file, import.meta.url), 'utf8');
  const input = {
    language: 'Solidity', sources: { [file]: { content } },
    settings: { evmVersion: 'shanghai', optimizer: { enabled: true, runs: 200 },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = out.errors?.filter((e) => e.severity === 'error');
  if (errors?.length) throw new Error(errors.map(x => x.formattedMessage).join('\n'));
  const c = out.contracts[file][name];
  return { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object };
}
