/** Política única de contraseñas administrativas (CLIs, activación/restablecimiento web). */

export const ADMIN_PASSWORD_MIN_LENGTH = 12;
export const ADMIN_PASSWORD_MAX_BYTES = 72;

export function validateAdminPassword(password: string): string | null {
  if (typeof password !== "string") return "Contraseña inválida";
  if (password.length < ADMIN_PASSWORD_MIN_LENGTH) return "La contraseña debe tener al menos 12 caracteres";
  const byteLength = Buffer.byteLength(password, "utf8");
  if (byteLength > ADMIN_PASSWORD_MAX_BYTES) return "La contraseña excede el límite de bcrypt de 72 bytes UTF-8; usa una contraseña más corta";
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return "La contraseña debe incluir al menos una mayúscula, una minúscula y un número";
  }
  for (const char of password) {
    if (char.codePointAt(0)! < 32 || char.codePointAt(0) === 127) return "La contraseña no puede contener caracteres de control";
  }
  return null;
}
