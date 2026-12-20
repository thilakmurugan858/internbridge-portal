import nodemailer from 'nodemailer';
import { config } from '../config/env';

const verifyEmailSetup = async () => {
  console.log('='.repeat(70));
  console.log('INTERNBRIDGE GMAIL / SMTP DIAGNOSTIC TOOL');
  console.log('='.repeat(70));

  const { host, port, user, password, from, secure } = config.email;

  console.log(`- EMAIL_HOST:     ${host || '<NOT SET>'}`);
  console.log(`- EMAIL_PORT:     ${port}`);
  console.log(`- EMAIL_SECURE:   ${secure}`);
  console.log(`- EMAIL_USER:     ${user || '<NOT SET>'}`);
  console.log(`- EMAIL_PASSWORD: ${password ? '<SET>' : '<NOT SET>'}`);
  console.log(`- EMAIL_FROM:     ${from}`);

  if (!host || !user || !password) {
    console.error('\n❌ SMTP NOT CONFIGURED: EMAIL_HOST, EMAIL_USER, and EMAIL_PASSWORD must be set in backend/.env.');
    console.error('   For Gmail SMTP, use:');
    console.error('   EMAIL_HOST=smtp.gmail.com');
    console.error('   EMAIL_PORT=587');
    console.error('   EMAIL_SECURE=false');
    console.error('   EMAIL_USER=your_gmail@gmail.com');
    console.error('   EMAIL_PASSWORD=your_16_char_gmail_app_password');
    process.exit(1);
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass: password },
  });

  try {
    console.log('\nVerifying SMTP connection & authentication...');
    await transporter.verify();
    console.log('✅ SMTP authentication & connection succeeded!');

    const testRecipient = process.argv[2] || user;
    console.log(`Sending diagnostic test email to ${testRecipient}...`);
    const info = await transporter.sendMail({
      from,
      to: testRecipient,
      subject: 'InternBridge SMTP Diagnostic Test',
      text: 'Your InternBridge Gmail/SMTP configuration is working correctly.',
    });

    console.log(`✅ Test email accepted by SMTP provider! Message ID: ${info.messageId}`);
    process.exit(0);
  } catch (err: any) {
    console.error(`\n❌ SMTP verification/delivery failed: ${err.message}`);
    process.exit(1);
  }
};

verifyEmailSetup();
