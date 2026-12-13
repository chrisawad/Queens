import { useState } from 'react'
import qrcode from 'qrcode-generator'

export default function ChallengeQR({ url }: { url: string }) {
  const [qrImage] = useState(() => {
    const code = qrcode(0, 'M')
    code.addData(url)
    code.make()
    return code.createDataURL(5)
  })
  return <img className="challenge-qr" src={qrImage} alt="QR code for this board’s leaderboard" />
}
