import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import Logo from '../components/Logo'

const strong = (p: string) => p.length >= 8 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p)

export default function Login() {
  const [mode, setMode] = useState<'entrar' | 'cadastrar' | 'recuperar'>('entrar')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setMsg(null)
    setBusy(true)
    try {
      if (mode === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw new Error('E-mail ou senha incorretos.')
      } else if (mode === 'cadastrar') {
        if (!strong(password)) throw new Error('A senha precisa de 8+ caracteres, com maiúscula, minúscula e número.')
        const { error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name } } })
        if (error) throw error
        setMsg({ ok: true, text: 'Conta criada! Confirme pelo link enviado ao seu e-mail e depois entre.' })
        setMode('entrar')
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/configuracoes' })
        if (error) throw error
        setMsg({ ok: true, text: 'Se o e-mail existir, você receberá um link para redefinir a senha.' })
      }
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 gap-6">
      <Logo />
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6 shadow-sm">
        <p className="text-base font-semibold text-slate-900">
          {mode === 'entrar' ? 'Entre na sua conta' : mode === 'cadastrar' ? 'Crie sua conta' : 'Recuperar senha'}
        </p>
        {mode === 'cadastrar' && (
          <div><label className="label">Nome</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required /></div>
        )}
        <div><label className="label">E-mail</label>
          <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        {mode !== 'recuperar' && (
          <div><label className="label">Senha</label>
            <input className="input" type="password" autoComplete={mode === 'entrar' ? 'current-password' : 'new-password'}
              value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        )}
        {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-600' : 'text-rose-600'}`}>{msg.text}</p>}
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? 'Aguarde…' : mode === 'entrar' ? 'Entrar' : mode === 'cadastrar' ? 'Cadastrar' : 'Enviar link'}
        </button>
        <div className="flex justify-between text-sm">
          <button type="button" className="text-emerald-600" onClick={() => setMode(mode === 'cadastrar' ? 'entrar' : 'cadastrar')}>
            {mode === 'cadastrar' ? 'Já tenho conta' : 'Criar conta'}
          </button>
          <button type="button" className="text-slate-500" onClick={() => setMode('recuperar')}>Esqueci a senha</button>
        </div>
      </form>
      <p className="text-xs text-slate-400">Seus dados ficam protegidos e visíveis apenas para você.</p>
    </div>
  )
}
