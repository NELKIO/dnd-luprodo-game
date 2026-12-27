/** Cut-paper panoramas, lit by the selected atmosphere. */
import type { MapDef } from '@luprodo/rules';
import { useId } from 'react';

export function ArenaArt({ id, map }: { id: string; map?: MapDef }) {
  const sky = useId();
  const light = useId();
  const ink = useId();
  if (map) {
    // Editor maps are literal floor plans, not a reskin of the courtyard.
    return (
      <svg className="bl-art bl-plan" viewBox={`0 0 ${map.size.w} ${map.size.d}`} aria-hidden>
        {map.brushes.map(({ id, kind, min, max }) => (
          <rect
            key={id}
            x={min.x}
            y={min.z}
            width={max.x - min.x}
            height={max.z - min.z}
            fill={kind === 'floor' ? '#47363a' : '#c18e54'}
            stroke="#170e17"
            strokeWidth=".1"
          />
        ))}
        {map.spawns.map(({ id, pos, faction }) => (
          <circle key={id} cx={pos.x} cy={pos.z} r=".44" fill={faction === 'party' ? '#87d7ed' : '#ff9586'} />
        ))}
      </svg>
    );
  }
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
          <stop offset=".55" stopColor="var(--sun)" />
          <stop offset="1" stopColor="#6b3029" />
        </linearGradient>
        <radialGradient id={light}>
          <stop stopColor="#fff0ad" stopOpacity=".52" />
          <stop offset="1" stopColor="#ff992b" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={ink} x2="0" y2="1">
          <stop stopColor="#422438" />
          <stop offset="1" stopColor="#170f1b" />
        </linearGradient>
      </defs>
      <g fill={`url(#${ink})`}>
        <rect width="320" height="112" fill={`url(#${sky})`} />
        <circle cx={road || caravan ? 222 : 160} cy="32" r="23" fill="var(--orb)" />
        <circle cx={road || caravan ? 222 : 160} cy="32" r="64" fill={`url(#${light})`} />
        <path fill="#86432b" opacity=".55" d="M0 29L70 60 126 36 182 59 280 26 320 56V112H0Z" />
        {id === 'floodedArchive' ? (
          <>
            <path fill="#264053" d="M0 0H320V77H0Z" />
            {[40, 100, 160, 220, 280].map((x) => (
              <g key={x} transform={`translate(${x} 60)`}>
                <path fill="#75b7c8" d="M-23 0V-22Q-23-40 0-51Q23-40 23-22V0Z" />
                <path stroke="#354455" strokeWidth="3" d="M0-51V0M-23-19H23" />
              </g>
            ))}
            <path fill="#152330" d="M0 48H320V54H0ZM0 56H320V60H0Z" />
            <path fill="#377992" d="M0 66H320V112H0Z" />
            <path fill="#1e2b34" d="M143 61H177L222 112H98Z" />
            {[-1, 1].map((side) => (
              <g key={side} transform={`translate(160 0) scale(${side} 1)`}>
                <path fill="#ab8054" d="M58 67V15H102V67ZM115 72V5H159V72Z" />
                {[20, 34, 48].map((y) => (
                  <path
                    key={y}
                    stroke="#261c22"
                    strokeWidth="10"
                    strokeDasharray="5 2 3 1 4 2"
                    d={`M61 ${y}h38m19 0h38`}
                  />
                ))}
                <path stroke="#96ddea" strokeWidth="2" d="M26 70h56m-19 6h59m-80 5h33m16 3h47" />
                <circle cx="43" cy="59" r="8" fill="none" stroke="#ffcf78" strokeWidth="3" />
                <path stroke="#ffcf78" strokeWidth="2" d="M35 59H51M43 51V68" />
              </g>
            ))}
          </>
        ) : id === 'skyOrrery' ? (
          <>
            <path fill="#242240" d="M0 0H320V112H0Z" />
            <path fill="#6572b0" d="M0 91L75 43L109 55L158 18L226 66L267 40L320 79V112H0Z" />
            <path
              fill="#141b31"
              stroke="#8ed8eb"
              d="M0 43H68L80 57H127L139 50H181L193 57H240L252 43H320V77L288 96L254 63H193L160 104L127 63H66L40 98L0 73Z"
            />
            <g stroke="#ffd686" strokeWidth="2" fill="none">
              <circle cx="160" cy="44" r="30" />
              <ellipse cx="160" cy="44" rx="41" ry="10" transform="rotate(-22 160 44)" />
              <ellipse cx="160" cy="44" rx="12" ry="32" transform="rotate(32 160 44)" />
              {[50, 270].map((x) => (
                <circle key={x} cx={x} cy="34" r="10" />
              ))}
            </g>
            <circle cx="160" cy="44" r="6" fill="#fff7c0" />
            <path fill="#b4faff" d="M92 12L77 37H89L82 57L105 29H92ZM220 18L209 40H218L216 57L232 34H223Z" />
          </>
        ) : id === 'eclipseForge' ? (
          <>
            <path fill="#532635" d="M0 0H320V112H0Z" />
            <path fill="#e86430" d="M0 44L160 67L320 44V112H0Z" />
            <path fill="#251320" d="M0 0H53V66H87L118 54H202L233 66H267V0H320V112H0Z" />
            <path fill="#ffe496" opacity=".8" d="M84 0H98L124 87H80ZM222 0H236L240 87H196Z" />
            <circle cx="160" cy="35" r="23" fill="#160f20" stroke="#ffcf65" strokeWidth="3" />
            <path fill="#ffc764" d="M125 58H191L178 70H168L176 80H144L151 70H137ZM130 84H190V88H130Z" />
            {[-1, 1].map((side) => (
              <g key={side} transform={`translate(160 0) scale(${side} 1)`}>
                <path fill="#ff9a42" d="M107 67L120 38L124 55L134 41L139 67Z" />
                <path d="M103 61H143L130 75H116Z" />
              </g>
            ))}
          </>
        ) : bridge ? (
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
            {[-1, 1].map((side) => (
              <g key={side} transform={`translate(160 0) scale(${side} 1)`}>
                <path
                  fill="none"
                  stroke="#f1b760"
                  strokeWidth=".65"
                  d="M36 21H64M38 23H62M39 24V69H61V24M36 70H64M96 21H124M99 24V69H121V24M96 70H124"
                />
                <path fill="#d5a159" opacity=".55" d="M42 25H44V68H42ZM102 25H104V68H102Z" />
                <circle cx="76" cy="53" r="28" fill={`url(#${light})`} />
                <path
                  d="M0 81H160M0 86H160M0 93H160M0 105H160M16 81L48 112M48 81L160 112"
                  stroke="#fec163"
                  strokeWidth=".6"
                  opacity=".55"
                />
              </g>
            ))}
            {academy ? (
              <g transform="translate(160 40)" stroke="#ffdf8b" fill="none">
                <circle r="31" fill="#2a1325" />
                <circle r="28" strokeDasharray=".6 2.15" strokeWidth="3" />
                <circle r="25" strokeWidth=".5" />
                <circle r="16" />
                {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
                  <path
                    key={angle}
                    d="M0 -25L4 -4 0 0 -4 -4Z"
                    transform={`rotate(${angle})`}
                    fill="#ffce77"
                    strokeWidth=".4"
                  />
                ))}
                <circle r="10" fill="#2a1325" />
                <path d="M0 -8L4 0 0 8 -4 0Z" fill="#fff6c4" />
              </g>
            ) : throne ? (
              <path d="M109 87V81H123V73H134V65H143L138 38 151 47 160 20 169 47 182 38 177 65H186V73H197V81H211V87Z" />
            ) : (
              <path fillRule="evenodd" d="M126 81V35H120V28H200V35H194V81ZM141 81V58A19 19 0 0 1 179 58V81Z" />
            )}
          </>
        )}
      </g>
      <circle cx="160" cy="39" r="56" fill={`url(#${light})`} opacity=".52" />
      <path
        fill="#fff3b9"
        d="M110 33l1 3 3 1-3 1-1 3-1-3-3-1 3-1zM213 15l1 3 3 1-3 1-1 3-1-3-3-1 3-1zM204 58l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"
      />
      <path
        stroke="#fff5de"
        strokeLinecap="round"
        strokeWidth="1.1"
        opacity=".78"
        d="M134 22h0M90 26h0M218 44h0M82 15h0M200 37h0M117 54h0M65 45h0M235 28h0M246 52h0M99 62h0M187 12h0M123 39h0"
      />
    </svg>
  );
}
