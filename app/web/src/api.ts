const lastChanges = new Map<string, Promise<unknown>>();

/** Changes of one thing reach the app in the order that the author made them. */
function inOrder<T>(path: string, send: () => Promise<T>) {
  const work = (lastChanges.get(path) ?? Promise.resolve()).then(send, send);
  lastChanges.set(path, work);
  return work;
}

/** With a `submission`, the app does this once, however often it is asked. */
export async function call<T = unknown>(method: string, path: string, body?: unknown, submission?: string): Promise<T> {
  const options = {
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(submission ? { "X-Submission": submission } : {}),
    },
    body: body === undefined ? null : JSON.stringify(body),
  };
  const send = () => fetch(`/api/${path}`, { method, ...options });
  const response = await (method === "PATCH" ? inOrder(path, send) : send()).catch(() => {
    throw new Error("The app is not running. Start it again in the terminal.");
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? "Something went wrong.");
  return data;
}

export async function uploadFile(projectId: string, file: File) {
  const response = await fetch(`/api/projects/${projectId}/files/${encodeURIComponent(file.name)}`, {
    method: "PUT",
    body: file,
  });
  if (!response.ok) throw new Error(((await response.json()) as { error: string }).error);
}

export const fileUrl = (projectId: string, path: string) =>
  `/api/projects/${projectId}/files?path=${encodeURIComponent(path)}`;
