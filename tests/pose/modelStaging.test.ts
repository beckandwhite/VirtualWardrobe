import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(__dirname, '../..');
const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts;

describe('web pose model staging', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'pose-staging-'));
    mkdirSync(join(directory, 'scripts'));
    mkdirSync(join(directory, 'assets/pose/movenet-singlepose-lite'), { recursive: true });
    copyFileSync(join(root, 'scripts/fetch-movenet.mjs'), join(directory, 'scripts/fetch-movenet.mjs'));
    writeFileSync(join(directory, 'assets/pose/movenet-singlepose-lite/model.json'), 'model');
    writeFileSync(join(directory, 'assets/pose/movenet-singlepose-lite/weights.bin'), 'weights');
    writeFileSync(join(directory, 'package.json'), JSON.stringify({
      scripts: {
        ...scripts,
        start: 'node -e ""',
        web: 'node -e ""',
        'build:web': 'node -e ""',
      },
    }));
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it.each(['start', 'web', 'build:web'])('stages the model before %s', (command) => {
    execFileSync('npm', ['run', command], { cwd: directory });
    expect(readFileSync(join(directory, 'public/pose/movenet-singlepose-lite/model.json'), 'utf8')).toBe('model');
    expect(readFileSync(join(directory, 'public/pose/movenet-singlepose-lite/weights.bin'), 'utf8')).toBe('weights');
  });
});
