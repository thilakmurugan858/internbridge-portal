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

    const projectId = process.env.FIREBASE_PROJECT_ID;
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

    return null;
  } catch (err: any) {
    console.error('[FirebaseAdmin] Initialization failed:', err?.message || 'Unknown error');
    return null;
  }
};
