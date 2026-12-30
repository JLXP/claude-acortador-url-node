import { Link } from 'react-router';
import { login } from '../api/client';
import { validateEmail, validatePassword } from '../auth/validation';
import { AuthForm, type AuthField } from './AuthForm';

const FIELDS: readonly AuthField[] = [
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email', validate: validateEmail },
  {
    name: 'password',
    label: 'Contraseña',
    type: 'password',
    autoComplete: 'current-password',
    validate: validatePassword,
  },
];

const STATUS_MESSAGES = {
  400: 'Revisa el email y la contraseña: el servidor no los aceptó.',
  401: 'Email o contraseña incorrectos.',
};

export function LoginPage() {
  return (
    <AuthForm
      key="login"
      title="Inicia sesión"
      fields={FIELDS}
      submitLabel="Iniciar sesión"
      pendingLabel="Iniciando sesión…"
      statusMessages={STATUS_MESSAGES}
      submit={(values) => login(values['email'] ?? '', values['password'] ?? '')}
      footer={
        <>
          ¿No tienes cuenta? <Link to="/register">Crear cuenta</Link>
        </>
      }
    />
  );
}
