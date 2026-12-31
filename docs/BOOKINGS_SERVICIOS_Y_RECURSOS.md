# Reservas — Servicios, recursos y formularios

## 1. Fuente de verdad comercial

El servicio (`BookingService`) **no duplica** nombre, descripción, precio, moneda ni configuración tributaria. Esos datos se leen en tiempo de ejecución desde el `Product` publicado asociado (`Product.type = BOOKABLE_SERVICE`) y su `publishedData`.

El panel **Servicios** muestra la información comercial en modo solo lectura y advierte cuando el producto no está publicado, oculto, sin precio o con configuración tributaria incompleta.

## 2. Campos configurables del servicio

| Campo | Descripción |
|---|---|
| `productId` | Producto comercial asociado (`BOOKABLE_SERVICE`), 1:1 |
| `durationMinutes` | Duración en minutos. `0` significa pendiente y bloquea reservas |
| `bufferBeforeMinutes` / `bufferAfterMinutes` | Preparación anterior y descanso posterior; forman parte de la ocupación efectiva |
| `modality` | `VIRTUAL`, `IN_PERSON`, `HYBRID` |
| `capacity` | Capacidad del servicio; en esta fase debe ser `1` |
| `resourceIds` | Profesionales/recursos responsables (N:M con prioridad) |
| `availabilityScheduleId` | Horario del servicio; si está vacío se usa el horario del recurso |
| `minNoticeMinutes` | Anticipación mínima para reservar |
| `maxHorizonDays` | Horizonte máximo de agendamiento |
| `slotIntervalMinutes` | Intervalo entre horarios de inicio |
| `cancellationPolicy` | Política estructurada: permiso cliente, anticipación, revisión de reembolso, texto, bandera de prueba |
| `reschedulePolicy` | Política estructurada: permiso cliente, anticipación, máximo de cambios, texto, bandera de prueba |
| `confirmationRequirements` | Requiere pago, confirmación automática tras pago, aprobación manual |
| `reminderOffsetsMinutes` | Minutos antes para recordatorios (ej. `[1440, 60]` de prueba) |
| `followUpDelayMinutes` | Seguimiento posterior a la asesoría |
| `meetingProvider` | `MANUAL` implementado; `GOOGLE_MEET`/`MICROSOFT_TEAMS`/`ZOOM` declarados sin integración |
| `active` | Estado operativo |
| `isTestData` | Identifica configuración de desarrollo/pruebas |
| `questions` | Preguntas adicionales activas/inactivas |
| `internalNotes` | Notas internas |

## 3. Completitud del servicio

`computeServiceCompleteness` evalúa en cada lectura:

**Bloqueantes (el servicio no puede recibir reservas):**

- Producto asociado no es `BOOKABLE_SERVICE`.
- Producto no publicado/oculto, precio pendiente/inválido, moneda inválida, no disponible.
- Configuración tributaria incompleta (`taxable` sin tarifa válida, etc.).
- Servicio inactivo.
- Duración pendiente o inválida (`0`).
- Buffers negativos, intervalo de rejilla inválido, capacidad distinta de 1.
- Anticipación negativa u horizonte inválido.
- Sin recurso activo asignado o recurso con capacidad distinta de 1.
- Sin horario activo con reglas válidas, zona horaria inválida o reglas inválidas.
- Pregunta obligatoria de selección sin opciones.

**Avisos (no bloquean):** política de cancelación/reprogramación pendiente, datos de desarrollo.

El diagnóstico se muestra claramente en el panel y se expone en Storefront como `bookable=false` con razón de indisponibilidad; los servicios incompletos nunca crean hold, pedido ni reserva.

## 4. Recursos reservables

`BookingResource` puede representar:

- Persona / profesional (`PERSON`)
- Sala (`ROOM`)
- Espacio (`SPACE`)
- Equipo (`EQUIPMENT`)
- Otro (`OTHER`)

Cada recurso tiene zona horaria IANA propia, capacidad (1 en esta fase), estado activo, bandera de prueba y horario opcional. Un profesional puede asociarse a varios servicios. La ocupación se controla **por recurso**, por lo que dos servicios distintos que comparten a la misma persona no pueden generar reservas simultáneas.

### Configuración inicial de Pao Barzallo (seed)

- Recurso compartido **Paola Barzallo** (`PERSON`, `America/Guayaquil`).
- Horario de desarrollo **“Horario de prueba (desarrollo)”** L–V 09:00–12:00 y 14:00–17:00, `isTestData=true`. No representa disponibilidad real.
- Servicios configurados sobre productos existentes:
  - **Impulsa tu negocio**: 60 min, virtual, producto $85 (precio en Productos).
  - **Estrategia de marca personal**: 45 min, virtual, producto $65 (precio en Productos).
  - **Visa Estados Unidos / Schengen / Canadá / México**: duración pendiente (`0`), asociados al mismo recurso y horario de prueba; incompletos y sin precio inventado.
- Políticas/recordatorios de estos servicios están marcados como **datos de desarrollo** (`isTestPolicy`, `isTestData`). No se inventaron horarios ni políticas reales de Paola.
- Los productos de Pao conservan su configuración comercial/tributaria existente; el seed **no la sobrescribe**. Mientras su configuración tributaria esté pendiente, los servicios aparecen incompletos y no aceptan reservas comerciales.
- Para validación funcional se creó el producto/servicio ficticio **“Asesoría de prueba (desarrollo)”** (`asesoria-prueba-desarrollo`), oculto de la landing de Pao mediante `attributes.devTest=true`, con precio ficticio $50, impuesto de prueba 0%, profesional ficticio y preguntas de ejemplo. Se identifica como dato de desarrollo en API y UI.

## 5. Formularios de asesorías

Tipos soportados: `SHORT_TEXT`, `LONG_TEXT`, `SINGLE_SELECT`, `MULTI_SELECT`, `CHECKBOX`. Cada pregunta configura etiqueta, ayuda, obligatoriedad, opciones, longitud máxima y orden.

Reglas de validación en servidor (`validateAnswers`): obligatorias, tipo correcto, opciones válidas, longitud máxima, preguntas pertenecientes al servicio y rechazo de preguntas ajenas.

Preguntas iniciales:

- Negocios (Impulsa): objetivo principal de la sesión (texto largo obligatorio).
- Marca personal: aspecto de marca personal que desea trabajar (texto largo obligatorio).
- Visas: orientación general (texto corto opcional); no se solicitan números de pasaporte, documentos de identidad, información financiera ni archivos sensibles.
- No se implementan expedientes migratorios ni almacenamiento documental de solicitantes.

## 6. Políticas y acciones del comprador

Las acciones `canReschedule`/`canCancel` devueltas al comprador requieren: estado válido, fecha futura, permiso explícito en la política y cumplimiento de anticipación mínima/máximo de cambios. Si la política está pendiente o no permite la acción, la UI lo indica y no ejecuta cambios. Los cambios administrativos quedan auditados y aplican validación de disponibilidad/concurrencia.
