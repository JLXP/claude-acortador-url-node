import { useState, type FormEvent } from 'react';
import { ApiError, createUrl, type ShortUrl } from '../api/client';
import { messageFor } from '../api/messages';
import { validateAlias, validateUrl } from '../validation';
import { CopyButton } from './CopyButton';

interface CreateUrlFormProps {
  onCreated: () => void;
  onSessionExpired: () => void;
}

const STATUS_MESSAGES = {
  400: 'El servidor no aceptó esa dirección. Revísala y vuelve a intentarlo.',
};

export function CreateUrlForm({ onCreated, onSessionExpired }: CreateUrlFormProps) {
  const [url, setUrl] = useState('');
  const [alias, setAlias] = useState('');
  const [urlError, setUrlError] = useState<string>();
  const [aliasError, setAliasError] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [created, setCreated] = useState<ShortUrl>();
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const focus = (name: string) =>
      form.querySelector<HTMLInputElement>(`[name="${name}"]`)?.focus();

    const wrongUrl = validateUrl(url);
    const wrongAlias = validateAlias(alias.trim());
    setUrlError(wrongUrl);
    setAliasError(wrongAlias);
    setFormError(undefined);
    setCreated(undefined);
    if (wrongUrl || wrongAlias) {
      focus(wrongUrl ? 'url' : 'alias');
      return;
    }

    setPending(true);
    try {
      setCreated(await createUrl(url.trim(), alias.trim()));
      setUrl('');
      setAlias('');
      onCreated();
    } catch (err) {
      const status = err instanceof ApiError ? err.status : undefined;
      if (status === 401) {
        onSessionExpired();
      } else if (status === 409) {
        setAliasError('Ese alias no está disponible. Prueba con otro.');
        focus('alias');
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
        <div className="field">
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
