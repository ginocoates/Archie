// Supply the browser worker message globals in the Node test process.
const { parentPort, workerData } = require("node:worker_threads");
globalThis.self = globalThis;
globalThis.postMessage = (value) => parentPort.postMessage(value);
require(workerData);
parentPort.on("message", (data) => globalThis.onmessage({ data }));
