import type { Auth } from 'firebase-admin/auth';

export const getFirebaseAdmin = (): Auth | null => {
  try {
    // Lazy-load firebase-admin so ESM-only transitive deps (e.g. jose) do not break Jest CJS loading
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { initializeApp, getApps, cert } = require('firebase-admin/app');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { getAuth } = require('firebase-admin/auth');
    if (getApps().length > 0) {
      return getAuth(getApps()[0]);
    }

    const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (serviceAccountJson) {
      const parsed = JSON.parse(serviceAccountJson);
      const app = initializeApp({
        credential: cert(parsed),
      });
      return getAuth(app);
    }

    const projectId = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

    if (projectId && clientEmail && privateKey) {
      const app = initializeApp({
        credential: cert({
          projectId,
          clientEmail,
          privateKey,
        }),
      });
      return getAuth(app);
    }

    // Local verification uses Firebase's public signing keys; revocation checks need service-account credentials.
    if (process.env.NODE_ENV === 'development' && projectId) {
      const app = initializeApp({ projectId });
      return getAuth(app);
    }

    return null;
  } catch (err: any) {
    console.error('[FirebaseAdmin] Initialization failed:', err?.message || 'Unknown error');
    return null;
  }
};

export const shouldCheckFirebaseTokenRevocation = (): boolean => {
  const hasServiceAccount =
    Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) ||
    Boolean(
      process.env.FIREBASE_PROJECT_ID &&
        process.env.FIREBASE_CLIENT_EMAIL &&
        process.env.FIREBASE_PRIVATE_KEY
    );

  return process.env.NODE_ENV !== 'development' || hasServiceAccount;
};
