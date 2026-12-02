import { colorName, displayName, initials, type Person } from './people'

/** 지금 접속 중인 사람 목록(얼굴·닉네임·색 이름). 「지금 접속」 창과 참여자 창이 같이 쓴다. */
export function PeopleList({ people }: { people: Person[] }) {
  const letters = initials(people)
  return (
    <ul className="people-list">
      {people.map((p, i) => (
        <li key={`${p.nickname}-${i}`}>
          <span className="avatar" data-two={Array.from(letters[i]).length > 1 || undefined} aria-hidden="true" style={{ background: p.color }}>
            {letters[i]}
          </span>
          <span className="people-name">{displayName(p)}</span>
          {colorName(p.color) && <span className="people-color">{colorName(p.color)}</span>}
        </li>
      ))}
    </ul>
  )
}
