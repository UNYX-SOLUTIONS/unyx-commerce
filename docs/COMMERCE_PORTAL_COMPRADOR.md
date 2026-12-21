# Portal del Comprador y Cuentas

## Autenticación separada
JWT de comprador con audiencia `customer`, `sv` (sessionVersion) y tenant/site; nunca reutiliza tokens/roles administrativos. Registro requiere verificación por correo antes de iniciar sesión; contraseñas con bcrypt; tokens de verificación (24 h) y recuperación (1 h) almacenados hasheados; reset invalida tokens previos e incrementa `sessionVersion` (invalida sesiones anteriores); cambio de contraseña autenticado hace lo mismo. Respuestas genéricas para evitar enumeración; rate limiting en endpoints públicos. Registro con correo de comprador invitado convierte la cuenta a ACTIVE sin verificar y conserva pedidos; el acceso y vinculación solo se habilitan tras verificar titularidad. No se envía contraseña por correo.

## Endpoints
- `POST /storefront/sites/:siteKey/customers/register|login|recover|resend-verification|verify|reset-password`
- `GET/PATCH /account`, `POST /account/password`, `POST /account/downloads/:grantId/token`
- `POST /downloads/resolve`, `POST /downloads/:grantId/file`, `POST /downloads/recover`

## Pao Barzallo
`AuthModal` conectado a las APIs reales (login/registro/recuperación; activación/reset usan enlaces seguros por correo). Portal `/mi-cuenta` muestra pedidos reales; `/mi-cuenta/guias` muestra descargas adquiridas y permite descargar; `/mi-cuenta/descargas?token=` resuelve enlaces de invitados sin requerir cuenta; `/mi-cuenta/verificar`, `/mi-cuenta/restablecer`, `/mi-cuenta/recuperar-descargas`. Se conserva diseño Pao, colores, tipografías, header/footer y responsive. El perfil demo (`AccountProfilePage`) y “Mis asesorías” permanecen informativos/preparados para la fase de reservas; no se presentan citas ficticias como reales.
