const mockInitializeApp = jest.fn();
const mockGetApps = jest.fn();
const mockCert = jest.fn();
const mockGetAuth = jest.fn();

jest.mock('firebase-admin/app', () => ({
  initializeApp: mockInitializeApp,
  getApps: mockGetApps,
  cert: mockCert,
}));
jest.mock('firebase-admin/auth', () => ({
  getAuth: mockGetAuth,
}));

import { getFirebaseAdmin, shouldCheckFirebaseTokenRevocation } from '../src/config/firebaseAdmin';

const firebaseEnvKeys = [
  'NODE_ENV',
  'FIREBASE_SERVICE_ACCOUNT_JSON',
  'FIREBASE_PROJECT_ID',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
  'GOOGLE_CLOUD_PROJECT',
];

describe('Firebase Admin local verification configuration', () => {
  const originalEnv = new Map<string, string | undefined>();

  beforeAll(() => {
    firebaseEnvKeys.forEach((key) => originalEnv.set(key, process.env[key]));
  });

  beforeEach(() => {
    firebaseEnvKeys.forEach((key) => delete process.env[key]);
    mockGetApps.mockReturnValue([]);
    mockInitializeApp.mockReturnValue({});
    mockGetAuth.mockReturnValue({});
  });

  afterEach(() => {
    firebaseEnvKeys.forEach((key) => {
      const value = originalEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  });

  it('initializes local ID-token verification with a project ID without service-account credentials', () => {
    process.env.NODE_ENV = 'development';
    process.env.FIREBASE_PROJECT_ID = 'local-test-project';

    expect(getFirebaseAdmin()).not.toBeNull();
    expect(mockInitializeApp).toHaveBeenCalledWith({ projectId: 'local-test-project' });
    expect(shouldCheckFirebaseTokenRevocation()).toBe(false);
  });

  it('requires service-account credentials outside development', () => {
    process.env.NODE_ENV = 'production';
    process.env.FIREBASE_PROJECT_ID = 'local-test-project';

    expect(getFirebaseAdmin()).toBeNull();
    expect(shouldCheckFirebaseTokenRevocation()).toBe(true);
  });
});
