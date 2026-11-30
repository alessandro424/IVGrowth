# Scoreboard de llamadas · IVGrowth

Dashboard en tiempo real de las llamadas de Aircall: cuántas llamadas se han hecho hoy, ranking de agentes, conectividad, conversaciones, minutos hablados, resultados por etiqueta, llamadas por hora, por número/cliente, entrantes perdidas y feed de las últimas llamadas.

- **Hoy** se refresca cada 30 s (en directo). **Ayer** y **7 días**, cada 5 min.
- Botón **Modo TV** para ponerlo en una pantalla de la oficina.
- Solo **lee** de Aircall. El token nunca llega al navegador: lo usa el servidor (`/api/stats`).
- Los teléfonos de los contactos se muestran enmascarados.

## Métricas

| Métrica | Cómo se calcula |
|---|---|
| Llamadas | Todas las llamadas (salientes + entrantes) del periodo |
| Conectadas | Llamadas con `answered_at` (alguien descolgó) |
| Conversaciones | Conectadas con más de `CONVERSATION_SECONDS` hablados (60 s por defecto) |
| Minutos hablados | Suma de `ended_at - answered_at` |
| Reuniones | Llamadas con alguna etiqueta de `MEETING_TAGS` (por defecto `Meeting booked`) |
| Entrantes perdidas | Entrantes terminadas sin contestar, con su motivo |

> Los resultados por etiqueta solo son útiles si el equipo etiqueta cada llamada al colgar en Aircall.

## Arrancar en local

```bash
cp .env.example .env   # rellena AIRCALL_API_ID y AIRCALL_API_TOKEN
npm start              # http://localhost:3000
```

No tiene dependencias: solo Node 18 o superior.

## Publicarlo en internet (Vercel)

1. En [vercel.com](https://vercel.com) → **Add New → Project** → importa este repositorio de GitHub.
2. En **Environment Variables** añade `AIRCALL_API_ID`, `AIRCALL_API_TOKEN` y, **muy recomendable**, `DASHBOARD_PASSWORD`.
3. **Deploy**. Cada `git push` vuelve a desplegar.

Vercel sirve `public/index.html` y la función `api/stats.js` sin configuración extra.

## Variables

| Variable | Obligatoria | Por defecto |
|---|---|---|
| `AIRCALL_API_ID` | sí | |
| `AIRCALL_API_TOKEN` | sí | |
| `DASHBOARD_PASSWORD` | no | sin clave |
| `DAILY_CALL_GOAL` | no | 0 (sin objetivo) |
| `MEETING_TAGS` | no | `Meeting booked` |
| `CONVERSATION_SECONDS` | no | 60 |
| `TIMEZONE` | no | `Europe/Madrid` |

## Límites de la API de Aircall

- 60 peticiones/minuto por empresa: el servidor cachea 20 s (hoy) y 5 min (ayer, 7 días).
- Transcripciones, resúmenes y sentimiento necesitan Aircall AI; con el plan actual devuelven 403.

## Estructura

```
api/stats.js      función serverless: /api/stats?range=today|yesterday|7d
lib/aircall.js    lectura de Aircall y cálculo de métricas
public/index.html el scoreboard
server.js         servidor local sin dependencias
```
