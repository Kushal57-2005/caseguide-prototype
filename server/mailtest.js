import 'dotenv/config';
import axios from 'axios';

async function sendTestMail() {
  const apiKey = process.env.MAILJET_API_KEY;
  const apiSecret = process.env.MAILJET_API_SECRET;
  const senderEmail = process.env.MAILJET_SENDER_EMAIL;
  const senderName = process.env.MAILJET_SENDER_NAME || 'CaseGuide';

  if (!apiKey || !apiSecret || !senderEmail) {
    console.error(
      'Missing MAILJET_API_KEY, MAILJET_API_SECRET, or MAILJET_SENDER_EMAIL in server/.env'
    );
    process.exit(1);
  }

  if (!senderEmail.includes('@')) {
    console.error(
      `Invalid MAILJET_SENDER_EMAIL ("${senderEmail}"). Set it to your verified sender email address in Mailjet (not the SMTP hostname).`
    );
    process.exit(1);
  }

  const authHeader = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');

  try {
    const response = await axios.post(
      'https://api.mailjet.com/v3.1/send',
      {
        Messages: [
          {
            From: {
              Email: senderEmail,
              Name: senderName,
            },
            To: [
              {
                Email: 'kuldeepwaykole57@gmail.com',
                Name: 'Kuldeep',
              },
            ],
            Subject: 'CaseGuide - Mailjet Test Email',
            TextPart:
              'Hello! This is a test email from CaseGuide using Mailjet.',
            HTMLPart: `
              <div style="font-family: Arial; padding: 20px;">
                <h2>Welcome to CaseGuide!</h2>
                <p>Your Mailjet integration is working.</p>
                <p>This is a test email sent using the Mailjet API.</p>
              </div>
            `,
          },
        ],
      },
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${authHeader}`,
        },
        timeout: 15000,
      }
    );

    console.log('Email sent successfully!');
    console.log(JSON.stringify(response.data, null, 2));
  } catch (error) {
    console.error('Email sending failed:');
    console.error(error.response?.data || error.message);
  }
}

sendTestMail();
