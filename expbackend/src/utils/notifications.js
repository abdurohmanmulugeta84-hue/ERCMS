const prisma = require('../prisma');
const { sendEmail } = require('../services/email');

/**
 * Create an in-app notification and optionally send email.
 */
async function sendNotification({ recipientId, notificationType, title, message, relatedObjectType = '', relatedObjectId = '' }) {
  try {
    await prisma.notification.create({
      data: {
        recipientId,
        notificationType,
        title,
        message,
        relatedObjectType,
        relatedObjectId: String(relatedObjectId),
      },
    });

    // Send email notification
    const user = await prisma.user.findUnique({ where: { id: recipientId } });
    if (user?.email) {
      await sendEmail({
        to: user.email,
        subject: `ERCMS — ${title}`,
        text: message,
      });
    }
  } catch (err) {
    console.error('[NOTIFICATION ERROR]', err.message);
  }
}

module.exports = { sendNotification };
