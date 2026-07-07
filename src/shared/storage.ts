export interface StorageArea {
  get(
    keys?: string | string[] | Record<string, unknown> | null,
  ): Promise<Record<string, unknown>>;
  set?(items: Record<string, unknown>): Promise<void>;
  remove?(keys: string | string[]): Promise<void>;
}

export async function readStorageValue<T>(
  storage: StorageArea,
  key: string,
): Promise<T | undefined> {
  const values = await storage.get(key);
  return values[key] as T | undefined;
}
