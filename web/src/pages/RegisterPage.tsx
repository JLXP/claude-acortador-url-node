import { Link } from 'react-router';
import { register } from '../api/client';
import { validateEmail, validateName, validateNewPassword } from '../auth/validation';
import { AuthForm, type AuthField } from './AuthForm';

const FIELDS: readonly AuthField[] = [
  { name: 'name', label: 'Nombre', type: 'text', autoComplete: 'name', validate: validateName },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email', validate: validateEmail },
  {
    name: 'password',
    label: 'Contraseña',
    type: 'password',
    autoComplete: 'new-password',
    hint: 'Al menos 8 caracteres.',
    validate: validateNewPassword,
  },
];

const STATUS_MESSAGES = {
  400: 'Revisa los datos: el servidor no los aceptó.',
  409: 'Ese email ya está registrado. Inicia sesión o usa otro email.',
};

export function RegisterPage() {
  return (
    <AuthForm
      key="register"
      title="Crea tu cuenta"
      fields={FIELDS}
      submitLabel="Crear cuenta"
      pendingLabel="Creando cuenta…"
      statusMessages={STATUS_MESSAGES}
      submit={(values) =>
        register(values['name'] ?? '', values['email'] ?? '', values['password'] ?? '')
      }
      footer={
        <>
          ¿Ya tienes cuenta? <Link to="/login">Iniciar sesión</Link>
        </>
      }
    />
  );
}
