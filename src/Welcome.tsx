import { ArrowRight, ChevronDown, GraduationCap, LockKeyhole, Sparkles } from "lucide-react";
import { useId, useRef, useState } from "react";
import { PlanetScene } from "./PlanetScene";
import "./welcome.css";

type WelcomeProps = {
  onStudent: () => void;
  onParent: (password: string) => boolean;
  isDefaultPassword: boolean;
  themes: React.ReactNode;
};

export function Welcome({ onStudent, onParent, isDefaultPassword, themes }: WelcomeProps) {
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  const formId = useId();
  const toggle = useRef<HTMLButtonElement>(null);

  function closeForm() {
    setExpanded(false);
    setError("");
    toggle.current?.focus();
  }

  function verify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("password") as HTMLInputElement;
    if (input.value && onParent(input.value)) return;
    setError(input.value ? "密码不对，请再试一次。" : "请输入家长密码。");
    input.focus();
    input.select();
  }

  return (
    <main className="app-shell welcome">
      <section className="welcome-card">
        <div className="welcome-art">
          <div>
            <h1>成长星球<Sparkles aria-hidden="true" size={28} /></h1>
            <p>每完成一份作业，就离目标近一点。</p>
          </div>
          <PlanetScene className="welcome-scene" />
        </div>
        <div className="welcome-entry">
          <h2>今天谁来打卡？</h2>
          <button className="welcome-action welcome-student" type="button" onClick={onStudent}>
            <GraduationCap aria-hidden="true" /> 学生进入 <ArrowRight aria-hidden="true" />
          </button>
          <button
            className="welcome-action welcome-parent"
            type="button"
            aria-expanded={expanded}
            aria-controls={formId}
            ref={toggle}
            onClick={() => expanded ? closeForm() : setExpanded(true)}
          >
            <LockKeyhole size={21} aria-hidden="true" /> 家长进入 <ChevronDown aria-hidden="true" size={21} />
          </button>
          <form
            id={formId}
            hidden={!expanded}
            onSubmit={verify}
            onKeyDown={(event) => { if (event.key === "Escape") closeForm(); }}
          >
            {expanded && (
              <>
                <div className="welcome-password">
                  <input
                    className="input"
                    type="password"
                    name="password"
                    placeholder="家长密码"
                    aria-label="家长密码"
                    aria-invalid={!!error}
                    aria-describedby={error ? `${formId}-error` : undefined}
                    autoComplete="current-password"
                    autoFocus
                    onChange={() => setError("")}
                  />
                  <button type="submit" className="primary-button">验证</button>
                </div>
                {error && <p className="welcome-error" id={`${formId}-error`} role="alert">{error}</p>}
                {isDefaultPassword && <p>初始密码为 admin，进入后可在设置中修改。</p>}
              </>
            )}
          </form>
          <div className="welcome-themes">
            <span>换个主题</span>
            {themes}
          </div>
        </div>
      </section>
    </main>
  );
}
