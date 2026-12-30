import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, ConnectionError, type AuthResult } from '../api/client';
import { saveToken } from '../auth/session';
import type { Validator } from '../auth/validation';

export interface AuthField {
  name: string;
  label: string;
  type: 'text' | 'email' | 'password';
  autoComplete: string;
  hint?: string;
  validate: Validator;
}

interface AuthFormProps {
  title: string;
  fields: readonly AuthField[];
  submitLabel: string;
  pendingLabel: string;
  /** Messages for the statuses this endpoint is expected to return. */
  statusMessages: Readonly<Record<number, string>>;
  submit: (values: Record<string, string>) => Promise<AuthResult>;
  footer: ReactNode;
}

function messageFor(err: unknown, statusMessages: Readonly<Record<number, string>>): string {
  if (err instanceof ConnectionError) {
    return 'No se pudo conectar con el servidor. Comprueba que esté en marcha y vuelve a intentarlo.';
  }
  const known = err instanceof ApiError ? statusMessages[err.status] : undefined;
  return known ?? 'Algo falló en el servidor. Vuelve a intentarlo en unos minutos.';
}

/** Shared by login and register: validate, call the API, store the token, go to the dashboard. */
export function AuthForm({
  title,
  fields,
  submitLabel,
  pendingLabel,
  statusMessages,
  submit,
  footer,
}: AuthFormProps) {
  const navigate = useNavigate();
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;

    const errors: Record<string, string> = {};
    for (const field of fields) {
      const message = field.validate(values[field.name] ?? '');
      if (message) errors[field.name] = message;
    }
    setFieldErrors(errors);
    setFormError(undefined);

    const firstInvalid = fields.find((field) => errors[field.name]);
    if (firstInvalid) {
      form.querySelector<HTMLInputElement>(`[name="${firstInvalid.name}"]`)?.focus();
      return;
    }

    setPending(true);
    try {
      const { token } = await submit(values);
      saveToken(token);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setFormError(messageFor(err, statusMessages));
      setPending(false);
    }
  }

  return (
    <main className="auth">
      <section className="auth-intro">
        <p className="brand">Snap</p>
        <p className="shrink" aria-hidden="true">
          <s>https://tienda.example.com/catalogo/otono/zapatillas?talla=42&amp;color=azul&amp;ref=boletin</s>
          <mark>snap/aZ3kP9q</mark>
        </p>
        <p className="tagline">Enlaces cortos que cuentan cada clic.</p>
      </section>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <h1>{title}</h1>
        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
        {fields.map((field) => {
          const error = fieldErrors[field.name];
          const note = error ?? field.hint;
          return (
            <div className="field" key={field.name}>
              <label htmlFor={field.name}>{field.label}</label>
              <input
                id={field.name}
                name={field.name}
                type={field.type}
                autoComplete={field.autoComplete}
                value={values[field.name] ?? ''}
                onChange={(e) => {
                  const { value } = e.target;
                  setValues((current) => ({ ...current, [field.name]: value }));
                  // The message described the old value; it is checked again on submit.
                  setFieldErrors(({ [field.name]: _fixed, ...rest }) => rest);
                }}
                aria-invalid={error !== undefined}
                aria-describedby={note ? `${field.name}-note` : undefined}
              />
              {note && (
                <p
                  id={`${field.name}-note`}
                  className={error ? 'note note-error' : 'note'}
                  role={error ? 'alert' : undefined}
                >
                  {note}
                </p>
              )}
            </div>
          );
        })}
        <button type="submit" disabled={pending}>
          {pending ? pendingLabel : submitLabel}
        </button>
        <p className="auth-footer">{footer}</p>
      </form>
    </main>
  );
}
