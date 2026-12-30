import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

export async function GET(request: Request) {
	// The `/auth/callback` route is required for the server-side auth flow implemented
	// by the SSR package. It exchanges an auth code for the user's session.
	// https://supabase.com/docs/guides/auth/server-side/nextjs
	const requestUrl = new URL(request.url)
	const code = requestUrl.searchParams.get('code')
	const origin = requestUrl.origin
	const nextParam = requestUrl.searchParams.get('next') ?? '/'
	// Only allow same-site relative paths so the redirect can't leave the site
	const next =
		nextParam.startsWith('/') &&
		!nextParam.startsWith('//') &&
		!nextParam.startsWith('/\\')
			? nextParam
			: '/'

	if (code) {
		const supabase = await createClient()
		const { error } = await supabase.auth.exchangeCodeForSession(code)
		if (!error) {
			return NextResponse.redirect(`${origin}${next}`)
		}
	}

	// return the user to an error page with instructions
	return NextResponse.redirect(
		`${origin}/login?message=Could not authenticate user`,
	)
}
