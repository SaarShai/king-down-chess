import { parentPort, workerData } from 'node:worker_threads';
import { loadEngine, W } from './bundle';
import { walk } from './walk';

const { api } = await loadEngine(W, { mutations: workerData.mutations });
parentPort!.postMessage(walk(api, workerData.options));
