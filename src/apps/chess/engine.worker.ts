/* Runs the computer opponent off of the main thread. Workers have their own copy of gameState.ts */
import { findMove, type EngineRequest } from "./engine.ts";

self.onmessage = ({data}: MessageEvent<EngineRequest>) => self.postMessage(findMove(data));
