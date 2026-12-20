export function getApiErrorMessage(error: unknown, fallback: string): string {
  const apiError = error as {
    response?: { data?: { error?: string; message?: string } };
    message?: string;
  };

  return (
    apiError?.response?.data?.error ||
    apiError?.response?.data?.message ||
    apiError?.message ||
    fallback
  );
}
