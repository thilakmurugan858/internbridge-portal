import dns from 'node:dns';
import mongoose from 'mongoose';
import { config } from './env';

export interface DBConnectionInfo {
  connected: boolean;
  type: 'atlas' | 'local' | 'in-memory' | 'disconnected';
  isPersistent: boolean;
  host?: string;
  name?: string;
  sanitizedUri?: string;
  authenticated?: boolean;
}

let connectionInfo: DBConnectionInfo = {
  connected: false,
  type: 'disconnected',
  isPersistent: false,
};

const globalForDb = globalThis as typeof globalThis & {
  __internbridgeDbConnectPromise?: Promise<boolean> | null;
};

/**
 * Masks credentials from any MongoDB connection string for safe console logging.
 * Replaces ://username:password@ with ://username:****@
 */
export const sanitizeMongoUri = (uri: string): string => {
  return uri.replace(/\/\/([^:]+):([^@]+)@/, '//$1:****@');
};

/**
 * Retrieves the current live database connection details.
 */
export const getDBConnectionInfo = (): DBConnectionInfo => {
  const isMongooseConnected = mongoose.connection.readyState === 1;
  return {
    ...connectionInfo,
    connected: isMongooseConnected,
  };
};

/**
 * Establishes and verifies a MongoDB connection (supports MongoDB Atlas, Local MongoDB, and In-Memory).
 * Executes an actual database ping before declaring the connection ready.
 */
export const connectDB = async (customUri?: string): Promise<boolean> => {
  if (!customUri && mongoose.connection.readyState === 1) {
    return true;
  }

  if (!customUri && globalForDb.__internbridgeDbConnectPromise) {
    return globalForDb.__internbridgeDbConnectPromise;
  }

  const runConnect = async (): Promise<boolean> => {
  const uri = customUri || config.mongoUri;
  const isAtlas = uri.startsWith('mongodb+srv://') || uri.includes('mongodb.net');
  const isCustomInMemory = customUri !== undefined && uri.includes('127.0.0.1') && !uri.includes('27017');

  if (isAtlas) {
    try {
      const dnsServers = config.mongoDnsServers.length > 0 ? config.mongoDnsServers : ['8.8.8.8', '1.1.1.1'];
      dns.setServers(dnsServers);
      console.log(`[MongoDB DNS] Applied custom DNS servers for Atlas SRV resolution: ${dnsServers.join(', ')}`);
    } catch (dnsErr: any) {
      console.warn(`[MongoDB DNS Warning] Failed configuring DNS servers: ${dnsErr.message}`);
    }
  }

  try {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    mongoose.set('strictQuery', true);

    // MongoDB Atlas DNS lookup and TLS handshake require up to 15s; local connections take < 3s
    const timeoutMs = isAtlas ? 15000 : 3000;

    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: timeoutMs,
    });

    // VERIFICATION: Run an actual ping command on the database to ensure read/write access
    if (mongoose.connection.db) {
      await mongoose.connection.db.admin().ping();
    } else {
      throw new Error('Database handle is undefined after connect');
    }

    const type: 'atlas' | 'local' | 'in-memory' = isAtlas
      ? 'atlas'
      : isCustomInMemory
      ? 'in-memory'
      : 'local';

    connectionInfo = {
      connected: true,
      type,
      isPersistent: type !== 'in-memory',
      host: mongoose.connection.host,
      name: mongoose.connection.name,
      sanitizedUri: sanitizeMongoUri(uri),
      authenticated: true,
    };

    if (isAtlas) {
      console.log(`✅ [MongoDB Atlas] Connected and verified successfully!`);
      console.log(`   Cluster Host: ${connectionInfo.host}`);
      console.log(`   Database:     ${connectionInfo.name}`);
      console.log(`   Storage Type: PERSISTENT CLOUD STORAGE`);
    } else if (isCustomInMemory) {
      console.log(`⚠️  [In-Memory MongoDB] Connected to ephemeral local instance: ${connectionInfo.sanitizedUri}`);
      console.log(`   Storage Type: EPHEMERAL / NON-PERSISTENT (Memory Only)`);
    } else {
      console.log(`✅ [Local MongoDB] Connected successfully to local database: ${connectionInfo.sanitizedUri}`);
      console.log(`   Storage Type: PERSISTENT LOCAL STORAGE`);
    }

    return true;
  } catch (error: any) {
    connectionInfo = {
      connected: false,
      type: 'disconnected',
      isPersistent: false,
      sanitizedUri: sanitizeMongoUri(uri),
      authenticated: false,
    };

    console.error(`\n[MongoDB Connection Error] Could not connect to target database.`);
    console.error(`Target URI: ${sanitizeMongoUri(uri)}`);
    console.error(`Reason:     ${error.message}`);

    try {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    } catch {}

    return false;
  }
  };

  if (!customUri) {
    globalForDb.__internbridgeDbConnectPromise = runConnect();
    const ok = await globalForDb.__internbridgeDbConnectPromise;
    if (!ok) {
      globalForDb.__internbridgeDbConnectPromise = null;
    }
    return ok;
  }

  return runConnect();
};

export const disconnectDB = async (): Promise<void> => {
  try {
    await mongoose.connection.close();
    connectionInfo = {
      connected: false,
      type: 'disconnected',
      isPersistent: false,
    };
  } catch (error) {
    console.error('[MongoDB] Error disconnecting:', error);
  }
};
