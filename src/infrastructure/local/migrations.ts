/** supabase/migrations/*.sql 을 파일명 순서대로 불러온다(로컬 모드·테스트 공용). */
const files = import.meta.glob('../../../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

export const MIGRATIONS: { name: string; sql: string }[] = Object.entries(files)
  .map(([path, sql]) => ({ name: path.split('/').pop()!, sql }))
  .sort((a, b) => a.name.localeCompare(b.name))
