'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'

const UUID_PATTERN =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function updateMaxRooms(userId: string, maxRooms: number) {
	if (typeof userId !== 'string' || !UUID_PATTERN.test(userId)) {
		throw new Error('Invalid user')
	}
	if (!Number.isInteger(maxRooms) || maxRooms < 1 || maxRooms > 100) {
		throw new Error('Max rooms must be a whole number from 1 to 100')
	}

	const supabase = await createClient()
	const {
		data: { user },
	} = await supabase.auth.getUser()

	if (!user) throw new Error('Unauthorized')

	// Verify requester is admin
	const { data: adminCheck } = await supabase
		.from('user_settings')
		.select('is_admin')
		.eq('user_id', user.id)
		.single()

	if (!adminCheck?.is_admin) throw new Error('Unauthorized')

	const { error } = await supabase
		.from('user_settings')
		.update({ max_rooms_allowed: maxRooms })
		.eq('user_id', userId)

	if (error) throw new Error('Could not update max rooms')

	revalidatePath('/admin')
}
