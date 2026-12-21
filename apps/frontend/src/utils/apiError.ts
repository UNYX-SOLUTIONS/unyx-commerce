interface ApiValidationIssue {
  path?: Array<string | number>;
  message?: string;
}

interface ApiErrorData {
  error?: string;
  message?: string;
  details?: ApiValidationIssue[];
}

function formatDetails(details: ApiValidationIssue[] | undefined): string {
  if (!Array.isArray(details) || details.length === 0) return "";
  const items = details
    .map((issue) => {
      const path = Array.isArray(issue.path) && issue.path.length > 0 ? issue.path.join(".") : "";
      const message = issue.message || "Valor inválido";
      return path ? `${path}: ${message}` : message;
    })
    .slice(0, 5);
  return items.length > 0 ? ` (${items.join("; ")})` : "";
}

export function getApiErrorMessage(error: unknown, fallback: string): string {
  const apiError = error as {
    response?: { data?: ApiErrorData };
    message?: string;
  };
  const data = apiError?.response?.data;

  return (
    (data?.error || data?.message || apiError?.message || fallback) +
    formatDetails(data?.details)
  );
}
