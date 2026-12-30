import { useState, type FormEvent } from 'react';
import { ApiError, createUrl, type NewUrl, type ShortUrl } from '../api/client';
import { messageFor } from '../api/messages';
import { validateAlias, validateExpiration, validateUrl } from '../validation';
import { CopyButton } from './CopyButton';

interface CreateUrlFormProps {
  onCreated: () => void;
  onSessionExpired: () => void;
}

const STATUS_MESSAGES = {
  400: 'El servidor no aceptó los datos. Revisa la dirección, el alias y la fecha.',
};

export function CreateUrlForm({ onCreated, onSessionExpired }: CreateUrlFormProps) {
  const [url, setUrl] = useState('');
  const [alias, setAlias] = useState('');
  const [expiration, setExpiration] = useState('');
  const [urlError, setUrlError] = useState<string>();
  const [aliasError, setAliasError] = useState<string>();
  const [expirationError, setExpirationError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [created, setCreated] = useState<ShortUrl>();
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const input = (name: string) => form.querySelector<HTMLInputElement>(`[name="${name}"]`);

    const wrongUrl = validateUrl(url);
    const wrongAlias = validateAlias(alias.trim());
    // A half-filled date reads as empty: without this check the link would never expire.
    const wrongExpiration = input('expiration')?.validity.badInput
      ? 'Completa la fecha y la hora, o borra ambas.'
      : validateExpiration(expiration);
    setUrlError(wrongUrl);
    setAliasError(wrongAlias);
    setExpirationError(wrongExpiration);
    setFormError(undefined);
    setCreated(undefined);
    if (wrongUrl || wrongAlias || wrongExpiration) {
      input(wrongUrl ? 'url' : wrongAlias ? 'alias' : 'expiration')?.focus();
      return;
    }

    setPending(true);
    try {
      const newUrl: NewUrl = { url: url.trim() };
      if (alias.trim() !== '') newUrl.alias = alias.trim();
      if (expiration !== '') newUrl.expiresAt = new Date(expiration).toISOString();
      setCreated(await createUrl(newUrl));
      setUrl('');
      setAlias('');
      setExpiration('');
      onCreated();
    } catch (err) {
      const status = err instanceof ApiError ? err.status : undefined;
      if (status === 401) {
        onSessionExpired();
      } else if (status === 409) {
        setAliasError('Ese alias no está disponible. Prueba con otro.');
        input('alias')?.focus();
      } else {
        setFormError(messageFor(err, STATUS_MESSAGES));
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="create" onSubmit={handleSubmit} noValidate>
      <h2>Acortar un enlace</h2>
      {formError && (
        <p className="form-error" role="alert">
          {formError}
        </p>
      )}
      <div className="create-fields">
        <div className="field field-wide">
          <label htmlFor="url">Dirección larga</label>
          <input
            id="url"
            name="url"
            type="url"
            autoComplete="off"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setUrlError(undefined);
            }}
            aria-invalid={urlError !== undefined}
            aria-describedby={urlError ? 'url-note' : undefined}
          />
          {urlError && (
            <p id="url-note" className="note note-error" role="alert">
              {urlError}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="alias">Alias (opcional)</label>
          <input
            id="alias"
            name="alias"
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={alias}
            onChange={(e) => {
              setAlias(e.target.value);
              setAliasError(undefined);
            }}
            aria-invalid={aliasError !== undefined}
            aria-describedby="alias-note"
          />
          <p
            id="alias-note"
            className={aliasError ? 'note note-error' : 'note'}
            role={aliasError ? 'alert' : undefined}
          >
            {aliasError ?? 'Si lo dejas vacío, creamos uno.'}
          </p>
        </div>
        <div className="field">
          <label htmlFor="expiration">Expira (opcional)</label>
          <input
            id="expiration"
            name="expiration"
            type="datetime-local"
            value={expiration}
            onChange={(e) => {
              setExpiration(e.target.value);
              setExpirationError(undefined);
            }}
            aria-invalid={expirationError !== undefined}
            aria-describedby="expiration-note"
          />
          <p
            id="expiration-note"
            className={expirationError ? 'note note-error' : 'note'}
            role={expirationError ? 'alert' : undefined}
          >
            {expirationError ?? 'Si lo dejas vacío, no expira.'}
          </p>
        </div>
        <button className="button" type="submit" disabled={pending}>
          {pending ? 'Acortando…' : 'Acortar enlace'}
        </button>
      </div>
      <div role="status">
        {created && (
          <p className="created">
            Enlace creado: <mark>{created.shortUrl}</mark>
            <CopyButton key={created.code} text={created.shortUrl} />
          </p>
        )}
      </div>
    </form>
  );
}
