import { Link } from 'react-router'
import { EmptyState } from './ui'

export function NotFound() {
  return (
    <EmptyState
      title="페이지를 찾을 수 없습니다"
      action={
        <Link to="/" className="text-brand-700">
          홈으로
        </Link>
      }
    />
  )
}
