import { createApp } from './app';
import { connectDB, sanitizeMongoUri, getDBConnectionInfo } from './config/db';
import { config } from './config/env';

const startServer = async () => {
  const app = createApp();

  const targetUri = config.mongoUri;
  const isAtlasTarget = targetUri.startsWith('mongodb+srv://') || targetUri.includes('mongodb.net');

  // Attempt database connection using configured MONGODB_URI
  console.log(`[Database Initialization] Connecting to: ${sanitizeMongoUri(targetUri)}`);
  let dbConnected = await connectDB();

  if (!dbConnected) {
    if (isAtlasTarget) {
      console.error('\n' + '='.repeat(80));
      console.error('❌ [MongoDB Atlas Error] Failed to connect to your configured MongoDB Atlas cluster!');
      console.error(`   Target URI: ${sanitizeMongoUri(targetUri)}`);
      console.error('\n   ACTION REQUIRED TO CONNECT MONGODB ATLAS:');
      console.error('   1. IP Whitelist: Go to Atlas -> Network Access -> Add IP Address -> Add Current IP (or 0.0.0.0/0).');
      console.error('   2. Database User: Ensure the username and password in MONGODB_URI are correct.');
      console.error('   3. Database Permissions: Ensure the user has "readWriteAnyDatabase" or readWrite privileges.');
      console.error('   4. Special Characters: If your password has special symbols (@, #, $), URL-encode them.');
      console.error('='.repeat(80) + '\n');
    }

    // In-memory fallback is ONLY permitted for local dev when NO Atlas URI was specified
    if (config.allowInMemoryDb && !isAtlasTarget) {
      console.warn('⚠️ [MongoDB] Local MongoDB service is offline. Starting temporary in-memory database...');
      try {
        const { MongoMemoryServer } = await import('mongodb-memory-server');
        const mongoServer = await MongoMemoryServer.create();
        const inMemoryUri = mongoServer.getUri();
        dbConnected = await connectDB(inMemoryUri);

        if (dbConnected) {
          console.warn('\n' + '*'.repeat(80));
          console.warn('⚠️  NOTICE: CURRENTLY RUNNING WITH EPHEMERAL IN-MEMORY DATABASE');
          console.warn('⚠️  DATA WILL NOT BE SAVED TO ATLAS AND WILL DISAPPEAR ON RESTART.');
          console.warn('⚠️  To use persistent cloud storage, set MONGODB_URI in backend/.env to your Atlas URI.');
          console.warn('*'.repeat(80) + '\n');

          const { seedDatabase } = await import('./utils/seedData.js');
          await seedDatabase({ force: false });
        }
      } catch (err: any) {
        console.error('❌ [MongoDB] Could not start in-memory database:', err.message);
      }
    } else if (isAtlasTarget) {
      console.warn('⚠️ [MongoDB] Embedded in-memory database was SUPPRESSED because a MongoDB Atlas URI is configured.');
      console.warn('⚠️ Please fix the Atlas connection parameters above to enable database operations.');
    }
  } else {
    // Persistent database connected (Atlas or Local)
    try {
      const { Internship } = await import('./models/Internship.js');
      const count = await Internship.countDocuments({ status: 'active' });
      if (count === 0) {
        console.log('[MongoDB] Database is empty. Safely populating initial demo data (non-destructive)...');
        const { seedDatabase } = await import('./utils/seedData.js');
        await seedDatabase({ force: false });
      }
    } catch (err: any) {
      console.warn('⚠️ [MongoDB] Error inspecting database collections:', err.message);
    }
  }

  const server = app.listen(config.port, '0.0.0.0', () => {
    const dbInfo = getDBConnectionInfo();
    console.log(`🚀 [InternBridge Backend API] Server running on http://localhost:${config.port}`);
    console.log(`📋 Health check: http://localhost:${config.port}/api/health`);
    console.log(`💾 Database Storage Mode: ${dbInfo.connected ? dbInfo.type.toUpperCase() + (dbInfo.isPersistent ? ' (PERSISTENT)' : ' (EPHEMERAL)') : 'DISCONNECTED'}`);
    console.log(`⚡ Environment: ${config.nodeEnv}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`\nReceived ${signal}. Shutting down gracefully...`);
    server.close(() => {
      console.log('HTTP server closed.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
};

startServer();
