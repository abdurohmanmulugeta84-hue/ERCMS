const { v4: uuidv4 } = require('uuid');

const generateRef = (prefix) => `${prefix}-${uuidv4().replace(/-/g, '').slice(0, 8).toUpperCase()}`;

module.exports = {
  generateContribRef:  () => generateRef('CONTRIB'),
  generatePaymentRef:  () => generateRef('PAY'),
  generatePayoutRef:   () => generateRef('PAYOUT'),
  generateOtp:         () => String(Math.floor(Math.random() * 1000000)).padStart(6, '0'),
};
