import mongoose from 'mongoose';
import { connectDB, getDBConnectionInfo, sanitizeMongoUri, disconnectDB } from '../config/db';
import { config } from '../config/env';

const verifyDatabase = async () => {
  console.log('='.repeat(70));
  console.log('🔍 INTERNBRIDGE DATABASE CONNECTION DIAGNOSTIC & VERIFICATION TOOL');
  console.log('='.repeat(70));

  const targetUri = config.mongoUri;
  const isAtlas = targetUri.startsWith('mongodb+srv://') || targetUri.includes('mongodb.net');

  console.log(`Target Configuration:`);
  console.log(`- Connection String:  ${sanitizeMongoUri(targetUri)}`);
  console.log(`- Target Environment: ${isAtlas ? 'MongoDB Atlas (Cloud Cluster)' : 'Local MongoDB Service'}`);
  console.log(`\nAttempting connection and executing live ping...`);

  const startTime = Date.now();
  const connected = await connectDB();
  const duration = Date.now() - startTime;

  if (!connected) {
    console.error('\n❌ VERIFICATION FAILED: Could not establish connection.');
    if (isAtlas) {
      console.error('\nAtlas Connection Checklist:');
      console.error('1. Network Access: Ensure your current IP is whitelisted in MongoDB Atlas.');
      console.error('2. Database User: Ensure the username and password in MONGODB_URI are correct.');
      console.error('3. Database Name: Ensure a database name is specified before query params (e.g., /internbridge).');
    } else {
      console.error('\nLocal MongoDB Checklist:');
      console.error('1. Is the MongoDB service running locally on port 27017?');
      console.error('2. To use cloud storage, set MONGODB_URI in backend/.env to your Atlas connection string.');
    }
    process.exit(1);
  }

  const info = getDBConnectionInfo();

  console.log('\n✅ VERIFICATION SUCCESSFUL!');
  console.log(`- Status:       CONNECTED`);
  console.log(`- Storage Mode: ${info.isPersistent ? 'PERSISTENT' : 'EPHEMERAL (IN-MEMORY)'}`);
  console.log(`- Type:         ${info.type.toUpperCase()}`);
  console.log(`- Host:         ${info.host}`);
  console.log(`- Database:     ${info.name}`);
  console.log(`- Latency:      ${duration}ms`);

  // Count documents in key collections to verify actual read operations
  try {
    const collections = await mongoose.connection.db!.listCollections().toArray();
    console.log(`- Collections:  ${collections.length} active collection(s) found`);
    for (const col of collections.slice(0, 5)) {
      const count = await mongoose.connection.db!.collection(col.name).countDocuments();
      console.log(`   • ${col.name}: ${count} document(s)`);
    }
    if (collections.length > 5) {
      console.log(`   • ...and ${collections.length - 5} more collections`);
    }
  } catch (err: any) {
    console.warn(`Could not inspect collections: ${err.message}`);
  }

  console.log('='.repeat(70));
  await disconnectDB();
  process.exit(0);
};

verifyDatabase();
