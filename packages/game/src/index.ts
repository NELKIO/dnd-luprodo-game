export { type AiReactionOptions, chooseAiCommand, chooseAiReaction } from './ai/brain';
export { type ActionRole, classifyAction, inferProfile, type TacticalProfile } from './ai/tactics';
export { createLivePositions, type LiveDeps, type LiveImpl, WALK_SPEED } from './client/live';
export {
  createPresentationQueue,
  PRESENTATION_TIMEOUT_PER_EVENT_MS,
  type PresentationQueueImpl,
} from './client/presentation';
export { createMockContent } from './mock/content';
export { FIXTURE_FILES, loadFixture } from './mock/fixtures';
export { createMockSession, createMockSessionFrom, type MockSessionOptions } from './mock/mockSession';
export { parseRichText, refName } from './richText';
export { rulesAdapter } from './rulesAdapter';
export {
  type BuildCheckpointOptions,
  type BuiltCheckpoint,
  buildCheckpoint,
} from './scenario/checkpoints';
export { type CreateSessionOptions, createSession, type LiveGameSession } from './session';
export { createLocalTransport } from './transport/local';
export * from './types';
