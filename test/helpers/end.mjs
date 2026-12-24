import {after} from 'node:test';
after(() => {
  for (const kind of ['uncaughtException', 'unhandledRejection']) process.on(kind, error => { console.error(error); process.exitCode = 1; });
  setTimeout(() => process.exit(), 5000).unref();
});
