import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { assemble } from './assemble.mjs';

const { home, play } = assemble(path => readFileSync(path, 'utf8'));
mkdirSync('dist/play', { recursive: true });
writeFileSync('dist/index.html', home);
writeFileSync('dist/play/index.html', play);
