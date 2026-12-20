/** Cut-paper panoramas, lit by the selected atmosphere. */
import { useId } from 'react';

export function ArenaArt({ id }: { id: string }) {
  const sky = useId();
  const road = id === 'provincialRoad',
    caravan = id === 'caravanAmbush',
    throne = id === 'throneHall',
    academy = id === 'academyHall',
    bridge = id === 'astralBridge';
  return (
    <svg className="bl-art" viewBox="0 0 320 112" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id={sky} x2="0" y2="1">
          <stop stopColor="var(--sky)" />
          <stop offset=".7" stopColor="var(--sun)" />
        </linearGradient>
      </defs>
      <rect width="320" height="112" fill={`url(#${sky})`} />
      <circle cx={road || caravan ? 222 : 160} cy="32" r="23" fill="#fff2bd" />
      <path fill="#86432b" opacity=".55" d="M0 29L70 60 126 36 182 59 280 26 320 56V112H0Z" />
      {bridge ? (
        <>
          <path fill="#382548" opacity=".8" d="M0 44L48 64V112H0ZM320 44L272 64V112H320Z" />
          <path d="M0 64H320V76H268A32 32 0 0 0 204 76H192A32 32 0 0 0 128 76H116A32 32 0 0 0 52 76H0Z" />
          <path d="M126 64V48L160 30L194 48V64H180V53L160 42L140 53V64Z" />
          <path
            fill="#9de0ff"
            opacity=".85"
            d="M62 24L68 38L62 46L56 38ZM258 22L264 36L258 44L252 36ZM160 12L166 23L160 30L154 23Z"
          />
          <circle cx="160" cy="54" r="5" fill="#ffd97a" />
        </>
      ) : caravan ? (
        <>
          <path fill="#542d1a" d="M0 44Q96 58 160 66Q238 48 320 42V112H0Z" />
          <path fill="#eebe75" d="M36 112Q156 80 164 74Q178 82 284 112Z" />
          {[14, 48, 272, 306].map((x, i) => (
            <path
              key={x}
              transform={`translate(${x} 82) scale(${i === 0 || i === 3 ? 1.15 : 0.85})`}
              d="M-23 0L-8-27H-18L-6-48H-13L0-82 14-48H7L21-27H9L27 0Z"
            />
          ))}
          {[116, 204].map((x) => (
            <g key={x} transform={`translate(${x} 78)`}>
              <path fill="#e6cfa2" d="M-24 0V-14A24 16 0 0 1 24-14V0Z" />
              <path d="M-28 0H28V10H-28Z" />
              <circle cx="-16" cy="11" r="7" />
              <circle cx="16" cy="11" r="7" />
              <circle cx="-16" cy="11" r="2.5" fill="#d8a25e" />
              <circle cx="16" cy="11" r="2.5" fill="#d8a25e" />
              <circle cx="29" cy="-4" r="3" fill="#ffd26e" />
            </g>
          ))}
        </>
      ) : road ? (
        <>
          <path fill="#542d1a" d="M0 42Q98 56 160 65Q236 48 320 41V112H0Z" />
          <path fill="#eebe75" d="M60 112Q277 74 157 64Q315 72 169 112Z" />
          {[0, 30, 74, 108, 247, 272, 310].map((x, i) => (
            <path
              key={x}
              transform={`translate(${x} 80) scale(${1.3 - Math.min(i, 6 - i) * 0.3})`}
              d="M-23 0L-8-27H-18L-6-48H-13L0-82 14-48H7L21-27H9L27 0Z"
            />
          ))}
        </>
      ) : (
        <>
          {[-1, 1].map((side) => (
            <g key={side} transform={`translate(160 0) scale(${side} 1)`}>
              <path opacity=".75" d="M38 81V42L53 27 68 42V51H93V16L108 0 123 16V81Z" />
              {[50, 110].map((x) => (
                <path
                  key={x}
                  transform={`translate(${x} 0)`}
                  d="M-13 81V19H-20V11H-17V0H18V11H22V19H14V81ZM-21 82V72H22V82Z"
                />
              ))}
              <path d="M0 81H160V112H0ZM135 0H160V100H135Z" />
              {throne || academy ? (
                <path d="M0 0H160V21H56L48 60Q40 22 0 5Z" />
              ) : (
                <path d="M70 0V43L81 55 92 43V0Z" fill="#983220" />
              )}
              <path fill="#ffc764" d="M74 64Q64 56 74 43Q74 51 79 53L82 47Q87 62 74 64Z" />
              <path d="M65 61H87L80 70V88H73V70Z" />
            </g>
          ))}
          {academy ? (
            <g fill="none" stroke="#fff5c9" strokeWidth="2">
              <circle cx="160" cy="42" r="28" />
              <path d="M160 12L186 57H134ZM160 72L134 27H186Z" />
            </g>
          ) : throne ? (
            <path d="M109 87V81H123V73H134V65H143L138 38 151 47 160 20 169 47 182 38 177 65H186V73H197V81H211V87Z" />
          ) : (
            <path fillRule="evenodd" d="M126 81V35H120V28H200V35H194V81ZM141 81V58A19 19 0 0 1 179 58V81Z" />
          )}
        </>
      )}
    </svg>
  );
}
