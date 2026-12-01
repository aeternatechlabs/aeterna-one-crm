const { sendEmail: dispatchEmail } = require('../../services/email/email.service');

const sendEmail = async ({ to, subject, htmlBody, textBody }) => {
  const isResendConfigured = Boolean(process.env.RESEND_API_KEY);
  const isDevelopmentMode =
    (process.env.EMAIL_PROVIDER || '').toLowerCase().trim() === 'development';

  if (!isResendConfigured || isDevelopmentMode) {
    return {
      status: 'dry_run',
      provider: 'development_dry_run',
      messageId: `dry_run_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
      recipient: to,
      subject,
      dispatchedAt: new Date(),
      note: 'Resend API key not configured. Executed in safe preview dry-run mode.',
    };
  }

  const result = await dispatchEmail({
    to,
    subject,
    html: htmlBody,
    text: textBody,
  });

  return {
    status: 'sent',
    provider: result.provider || 'resend',
    messageId: result.messageId || `live_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    recipient: to,
    subject,
    dispatchedAt: new Date(),
  };
};

module.exports = {
  sendEmail,
};
