// Same rules as the API: auth.routes.ts for accounts, urls.service.ts for links.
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

const MAX_URL_LENGTH = 2048;
const ALIAS_PATTERN = /^[0-9A-Za-z_-]{3,32}$/;

export const validateUrl: Validator = (value) => {
  const url = value.trim();
  if (url === '') return 'Pega la dirección que quieres acortar.';
  if (url.length > MAX_URL_LENGTH) return `Usa una dirección de ${MAX_URL_LENGTH} caracteres o menos.`;
  return /^https?:\/\//i.test(url) && URL.canParse(url)
    ? undefined
    : 'Escribe la dirección completa, con http:// o https://.';
};

/** The alias is optional, so an empty value is fine. */
export const validateAlias: Validator = (value) =>
  value === '' || ALIAS_PATTERN.test(value)
    ? undefined
    : 'Usa de 3 a 32 letras sin acentos, números, guiones o guiones bajos.';

/** The value of a datetime-local input: local time, or empty when the link never expires. */
export const validateExpiration: Validator = (value) =>
  value === '' || new Date(value).getTime() > Date.now()
    ? undefined
    : 'Elige una fecha y hora futuras.';
