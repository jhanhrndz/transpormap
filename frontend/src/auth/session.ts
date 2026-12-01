export type AuthSession = Readonly<{ issuer: string; subject: string; accessToken: string }>;
export interface SessionSource {
  getSnapshot(): AuthSession | null;
  subscribe(listener: () => void): () => void;
  request?: typeof fetch;
}
export const unavailableSession: SessionSource = {
  getSnapshot: () => null,
  subscribe: () => () => {},
};
