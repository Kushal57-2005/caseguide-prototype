/**
 * @file emailService.js
 * @description Transactional email service integrating with the official Mailjet Send API v3.1
 * for sending CaseGuide verification OTP emails.
 */

import axios from 'axios';
import { config } from '../config/env.js';

const MAILJET_SEND_URL = 'https://api.mailjet.com/v3.1/send';

export class EmailServiceError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.name = 'EmailServiceError';
    this.statusCode = statusCode;
  }
}

export function isMailjetConfigured() {
  return Boolean(
    config.mailjetApiKey &&
      config.mailjetApiSecret &&
      config.mailjetSenderEmail
  );
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates responsive HTML and plain-text email content for 6-digit OTP verification.
 */
export function buildOtpEmailTemplate({ name = '', otp, expiresInMinutes = 5 }) {
  const safeName = escapeHtml(name.trim() || 'there');
  const safeOtp = escapeHtml(otp);
  const subject = 'Verify your email address – CaseGuide';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f3ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f3ef;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e5e2da;border-radius:14px;overflow:hidden;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
          <tr>
            <td style="background-color:#111827;padding:24px 32px;border-bottom:3px solid #d97706;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:700;color:#ffffff;letter-spacing:-0.01em;">
                      Case<span style="color:#f59e0b;">Guide</span>
                    </span>
                    <div style="font-size:12px;color:#9ca3af;margin-top:4px;letter-spacing:0.03em;">
                      AI Legal Information Assistant • Indian Motor Vehicle Law
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 12px 0;font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:600;color:#111827;">
                Verify your email address
              </h1>
              <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#374151;">
                Hello ${safeName},
              </p>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#374151;">
                You are receiving this email because a verification code was requested to create or verify your <strong>CaseGuide</strong> account. Enter the 6-digit code below to verify your email address:
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
                <tr>
                  <td align="center" style="background-color:#faf8f5;border:1px dashed #d97706;border-radius:10px;padding:20px 16px;">
                    <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.12em;color:#6b7280;margin-bottom:8px;">
                      Your Verification Code
                    </div>
                    <div style="font-family:'Courier New',Courier,monospace;font-size:36px;font-weight:700;letter-spacing:10px;color:#111827;line-height:1.2;">
                      ${safeOtp}
                    </div>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;color:#4b5563;">
                This code will expire in <strong>${expiresInMinutes} minutes</strong> and can only be used once.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px 0;">
                <tr>
                  <td style="background-color:#fffbeb;border-left:4px solid #d97706;border-radius:6px;padding:12px 14px;">
                    <p style="margin:0;font-size:13px;line-height:1.5;color:#92400e;">
                      <strong>Security Notice:</strong> Never share this verification code with anyone. CaseGuide representatives will never ask you for your OTP. If you did not request this code, you can safely ignore this email.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="background-color:#f9fafb;padding:18px 32px;border-top:1px solid #e5e7eb;text-align:center;">
              <p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">
                Sent by <strong>CaseGuide</strong> • Automated verification message, please do not reply.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    'CaseGuide — Verify your email address',
    '',
    `Hello ${name.trim() || 'there'},`,
    '',
    'You received this email because a verification code was requested for your CaseGuide account.',
    '',
    `Your 6-digit verification code is: ${otp}`,
    '',
    `This code expires in ${expiresInMinutes} minutes and can only be used once.`,
    'Security Notice: Never share this OTP with anyone. If you did not request this verification, you can safely ignore this email.'
  ].join('\n');

  return { subject, html, text };
}

/**
 * Sends a 6-digit OTP email via Mailjet Send API v3.1.
 * Never logs the OTP or Mailjet credentials.
 */
export async function sendOtpEmail({ toEmail, name = '', otp }) {
  if (!isMailjetConfigured()) {
    throw new EmailServiceError(
      'Email verification service (Mailjet) is not configured on the server.',
      503
    );
  }

  const { subject, html, text } = buildOtpEmailTemplate({
    name,
    otp,
    expiresInMinutes: 5
  });

  const authHeader = Buffer.from(
    `${config.mailjetApiKey}:${config.mailjetApiSecret}`
  ).toString('base64');

  const payload = {
    Messages: [
      {
        From: {
          Email: config.mailjetSenderEmail,
          Name: config.mailjetSenderName || 'CaseGuide'
        },
        To: [
          {
            Email: toEmail,
            Name: name?.trim() || toEmail
          }
        ],
        Subject: subject,
        TextPart: text,
        HTMLPart: html
      }
    ]
  };

  try {
    const response = await axios.post(MAILJET_SEND_URL, payload, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${authHeader}`
      },
      timeout: 15000
    });

    const msgStatus = response.data?.Messages?.[0]?.Status;
    if (msgStatus && msgStatus !== 'success') {
      throw new EmailServiceError('Failed to deliver verification email via Mailjet.', 502);
    }

    return {
      delivered: true,
      messageId: response.data?.Messages?.[0]?.To?.[0]?.MessageID || null
    };
  } catch (error) {
    if (error instanceof EmailServiceError) {
      throw error;
    }

    const status = error.response?.status;
    console.error(`[caseGuide-Email] Mailjet delivery failure (status: ${status || 'network'}).`);

    if (status === 401 || status === 403) {
      throw new EmailServiceError(
        'Email service authentication failed. Please verify Mailjet API credentials.',
        502
      );
    }

    if (status === 429) {
      throw new EmailServiceError(
        'Email service rate limit reached. Please try again in a few moments.',
        429
      );
    }

    
  }
}
