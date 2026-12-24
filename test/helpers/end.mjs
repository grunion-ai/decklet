import {beforeEach, afterEach} from 'node:test';

const LIMIT = +process.env.QUIET_LIMIT || 60;
if (process.env.NODE_TEST_CONTEXT) {
  let running = 0, quiet = 0;
  beforeEach(() => { running++; });
  afterEach(() => { running--; });
  setInterval(() => {
    quiet = running ? 0 : quiet + 1;
    if (quiet < LIMIT) return;
    console.error(`No test ran in this file for ${LIMIT} seconds, and something it opened keeps it from ending: a browser, a server or a wait. The file ends here and counts as failed.`);
    process.exit(1);
  }, 1000).unref();
}
