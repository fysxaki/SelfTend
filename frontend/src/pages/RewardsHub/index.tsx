import { GiftOutlined, HeartOutlined } from '@ant-design/icons'
import { Segmented } from 'antd'
import { lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'

const Rewards = lazy(() => import('@/pages/Rewards'))
const WishPage = lazy(() => import('@/pages/Wish'))

type Tab = 'shop' | 'wish'

// 奖励商店和心愿都是「积分怎么花」，合成一页；切换状态放在 URL 里，刷新和分享都能保留
export default function RewardsHub() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'wish' ? 'wish' : 'shop'

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 20, position: 'relative', zIndex: 2 }}>
        <Segmented
          value={tab}
          onChange={(v) => setParams(v === 'wish' ? { tab: 'wish' } : {}, { replace: true })}
          options={[
            { value: 'shop', label: '奖励商店', icon: <GiftOutlined /> },
            { value: 'wish', label: '心愿', icon: <HeartOutlined /> },
          ]}
        />
      </div>
      <Suspense fallback={null}>
        {tab === 'wish' ? <WishPage /> : <Rewards />}
      </Suspense>
    </div>
  )
}
