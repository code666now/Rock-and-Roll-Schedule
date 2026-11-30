import Image from 'next/image'

type AppLogoProps = {
  className?: string
  imageClassName?: string
  alt?: string
  priority?: boolean
}

export default function AppLogo({
  className,
  imageClassName,
  alt = 'Rock and Roll Schedule',
  priority = false,
}: AppLogoProps) {
  return (
    <span className={className}>
      <Image
        src="/rr-schedule-logo.png"
        alt={alt}
        width={512}
        height={512}
        className={imageClassName}
        priority={priority}
      />
    </span>
  )
}
