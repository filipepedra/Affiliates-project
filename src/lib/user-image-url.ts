export function getHttpsImageUrlOrNull(
  imageUrl: string | null | undefined
): string | null {
  return imageUrl?.startsWith("https://") ? imageUrl : null;
}
