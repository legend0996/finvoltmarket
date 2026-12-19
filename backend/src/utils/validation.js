export function normalizePhone(value) {
  return String(value || '').trim().replace(/[^0-9]/g, '');
}

export function validatePassword(password) {
  const value = String(password || '');
  const digitCount = (value.match(/[0-9]/g) || []).length;
  return {
    valid: (value.match(/[A-Z]/g) || []).length >= 2
      && /[a-z]/.test(value)
      && digitCount >= 2 && digitCount <= 5
      && /[!@#$%^&*(),.?":{}|<>_-]/.test(value),
    digitCount,
  };
}

export function validateRegistration(body) {
  const errors = {};
  const username = String(body.username || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const whatsapp_phone = normalizePhone(body.whatsapp_phone);
  if (!username || username.length > 50) errors.username = 'Username is required and must be 50 characters or fewer';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'A valid email is required';
  if (!/^\d{7,15}$/.test(whatsapp_phone)) errors.whatsapp_phone = 'Phone must contain 7–15 digits in international format';
  if (body.password !== body.confirm_password) errors.confirm_password = 'Passwords do not match';
  if (!validatePassword(body.password).valid) {
    errors.password = 'Password needs 2 uppercase letters, 1 lowercase letter, 2–5 digits, and 1 special character';
  }
  return { valid: Object.keys(errors).length === 0, errors, data: { username, email, whatsapp_phone } };
}
