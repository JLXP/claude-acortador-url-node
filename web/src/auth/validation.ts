// Same rules as src/modules/auth/auth.routes.ts in the API.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

/** Each validator returns the message to show, or undefined when the value is fine. */
export type Validator = (value: string) => string | undefined;

export const validateName: Validator = (value) =>
  value.trim() === '' ? 'Escribe tu nombre.' : undefined;

export const validateEmail: Validator = (value) =>
  EMAIL_PATTERN.test(value.trim())
    ? undefined
    : 'Escribe un email válido, por ejemplo ana@correo.com.';

export const validatePassword: Validator = (value) =>
  value === '' ? 'Escribe tu contraseña.' : undefined;

export const validateNewPassword: Validator = (value) =>
  value.length < MIN_PASSWORD_LENGTH
    ? `Usa al menos ${MIN_PASSWORD_LENGTH} caracteres.`
    : undefined;
