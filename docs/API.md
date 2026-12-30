# API de Snap

Base en desarrollo: `http://localhost:3000`. Las peticiones y respuestas usan JSON, salvo la redirección (`302`) y el borrado (`204`), que no devuelven JSON. Las fechas se devuelven en ISO-8601 UTC con milisegundos.

| Método y ruta | Auth | Descripción |
|---|---|---|
| `GET /health` | No | Estado del servicio |
| `POST /auth/register` | No | Crear cuenta |
| `POST /auth/login` | No | Iniciar sesión |
| `POST /urls` | Sí | Crear URL corta |
| `GET /urls` | No | Listar las URLs de todos los usuarios |
| `DELETE /urls/:code` | Sí | Borrar una URL propia |
| `GET /dashboard` | Sí | Estadísticas del usuario |
| `GET /:code` | No | Redirigir a la URL original |

## Autenticación

Registro y login devuelven un JWT válido durante 24 horas. Se envía en cada petición protegida:

```
Authorization: Bearer <token>
```

Un token ausente, inválido o caducado responde `401`. No hay endpoint de logout: el cliente descarta el token, que sigue siendo válido en el servidor hasta que caduca.

## Errores

```json
{ "error": "Bad Request", "message": "\"url\" must be a valid absolute URL" }
```

| Código | Significado |
|---|---|
| `400` | Datos o JSON inválidos |
| `401` | Credenciales o token inválidos |
| `403` | La URL pertenece a otro usuario |
| `404` | Ruta o código inexistente |
| `409` | Email o alias no disponible |
| `410` | La URL corta ha expirado |
| `500` | Error interno; en producción no incluye `message` |

## Cuentas

### `POST /auth/register`

```json
{ "name": "Ana", "email": "ana@example.com", "password": "al-menos-8-caracteres" }
```

`201`:

```json
{
  "user": { "id": 1, "email": "ana@example.com", "name": "Ana", "createdAt": "2026-12-29T10:00:00.000Z" },
  "token": "<jwt>"
}
```

El email se guarda en minúsculas. Errores: `400`, `409` si ya está registrado.

### `POST /auth/login`

Recibe `email` y `password`. Responde `200` con la misma forma que el registro. Errores: `400`, `401`.

## URLs

### `POST /urls`

| Campo | Obligatorio | Reglas |
|---|---|---|
| `url` | Sí | Absoluta, `http` o `https`, máximo 2048 caracteres |
| `alias` | No | 3-32 caracteres: letras sin acentos, números, `-` y `_`. Distingue mayúsculas. Sin él se genera un código de 7 caracteres |
| `expiresAt` | No | ISO-8601 con zona horaria y en el futuro. Sin él, la URL no expira |

Los campos opcionales se omiten; `null` o una cadena vacía responden `400`.

```json
{ "url": "https://example.com/oferta", "alias": "oferta", "expiresAt": "2027-01-31T18:00:00Z" }
```

`201`, con cabecera `Location: /oferta`:

```json
{
  "code": "oferta",
  "originalUrl": "https://example.com/oferta",
  "createdAt": "2026-12-29T10:00:00.000Z",
  "expiresAt": "2027-01-31T18:00:00.000Z",
  "shortUrl": "http://localhost:3000/oferta"
}
```

`expiresAt` es `null` si la URL no expira. Errores: `400`, `401`, `409` si el alias está ocupado o reservado (`app`, `auth`, `dashboard`, `health`, `urls`).

### `GET /urls`

`200` con `{ "urls": [...] }`, de más nueva a más antigua y con la misma forma que la creación. Es público e incluye las URLs de todos los usuarios, también las expiradas.

### `DELETE /urls/:code`

`204` sin cuerpo. Borra también sus clics. Errores: `401`, `403`, `404`.

### `GET /:code`

- `302` a la URL original. Registra un clic, salvo en peticiones `HEAD` o de bots conocidos.
- `404` si el código no existe.
- `410` desde el instante de `expiresAt`, sin registrar el clic.

Una URL expirada no se borra: sigue en el dashboard y su código sigue ocupado hasta que se elimine.

## Dashboard

### `GET /dashboard`

| Parámetro | Por defecto | Valores |
|---|---|---|
| `range` | `30d` | `7d`, `30d`, `90d` |
| `limit` | `50` | 1-100 |
| `offset` | `0` | 0 o más |

`200` (recortada):

```json
{
  "range": { "key": "30d", "days": 30, "start": "…", "end": "…", "timezone": "UTC" },
  "summary": { "totalUrls": 1, "totalClicks": 12, "rangeClicks": 7, "uniqueVisitors": 5 },
  "trend": { "current": 7, "previous": 5, "changePct": 40 },
  "timeline": [{ "date": "2026-12-29", "clicks": 7 }],
  "urls": [
    {
      "code": "oferta",
      "originalUrl": "https://example.com/oferta",
      "createdAt": "2026-12-29T10:00:00.000Z",
      "expiresAt": "2027-01-31T18:00:00.000Z",
      "totalClicks": 12,
      "rangeClicks": 7,
      "lastClickAt": "2026-12-29T12:00:00.000Z",
      "expired": false,
      "shortUrl": "http://localhost:3000/oferta"
    }
  ],
  "pagination": { "limit": 50, "offset": 0, "total": 1 }
}
```

- `rangeClicks`, `uniqueVisitors` y `timeline` cubren el periodo de `range`; `totalClicks`, todo el histórico.
- `trend.changePct` es `null` si el periodo anterior no tuvo clics.
- `urls` se ordena por clics del periodo y, en empate, por la más nueva.
- `lastClickAt` es `null` si no hay clics.

Errores: `400`, `401`.

## Salud

`GET /health` responde `200` con `status`, `database`, `uptime` y `timestamp`, o `503` si la base de datos falla.
