'use client'

import { Send } from 'lucide-react'
import { use, useEffect, useRef, useState } from 'react'
import type { Message, Profile } from '@/types'
import { createClient } from '@/utils/supabase/client'
import Avatar from './Avatar'

type MessageWithProfile = Message & {
	profiles: Pick<Profile, 'username' | 'display_name' | 'avatar_url'> | null
}

export default function ChatRoom({
	roomIdPromise,
	userIdPromise,
}: {
	roomIdPromise: Promise<string>
	userIdPromise: Promise<string>
}) {
	const [messages, setMessages] = useState<MessageWithProfile[]>([])
	const [content, setContent] = useState('')
	const supabase = createClient()
	const messagesEndRef = useRef<HTMLDivElement>(null)

	const userId = use(userIdPromise)
	const roomId = use(roomIdPromise)
	useEffect(() => {
		const fetchMessages = async () => {
			const { data } = await supabase
				.from('messages')
				.select('*, profiles(username, display_name, avatar_url)')
				.eq('room_id', roomId)
				.order('created_at', { ascending: true })

			if (data) setMessages(data)
		}

		fetchMessages()

		const channel = supabase
			.channel(`room:${roomId}`)
			.on(
				'postgres_changes',
				{
					event: 'INSERT',
					schema: 'public',
					table: 'messages',
					filter: `room_id=eq.${roomId}`,
				},
				async (payload: { new: { id: string } }) => {
					// Fetch the full message with profile data
					const { data } = await supabase
						.from('messages')
						.select(
							'*, profiles(username, display_name, avatar_url)',
						)
						.eq('id', payload.new.id)
						.single()

					if (data) {
						setMessages((prev) => [...prev, data])
					}
				},
			)
			.subscribe()

		return () => {
			supabase.removeChannel(channel)
		}
	}, [roomId, supabase])

	useEffect(() => {
		if (messages.length > 0) {
			messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
		}
	}, [messages.length])

	const sendMessage = async (e: React.SubmitEvent<HTMLFormElement>) => {
		e.preventDefault()
		if (!content.trim()) return

		const { error } = await supabase.from('messages').insert({
			room_id: roomId,
			user_id: userId,
			content: content.trim(),
		})

		if (error) {
			console.error('Error sending message:', error)
		} else {
			setContent('')
		}
	}

	return (
		<div className="flex max-h-145 w-full flex-1 flex-col overflow-hidden rounded-lg border border-gray-200 bg-white md:max-h-196 dark:border-neutral-800">
			<div className="flex-1 space-y-4 overflow-y-auto">
				{messages.map((message) => (
					<div
						className={`flex ${message.user_id === userId ? 'flex-row-reverse' : 'flex-row'} items-end gap-2`}
						key={message.id}
					>
						<Avatar
							name={
								message.profiles?.display_name ||
								message.profiles?.username
							}
							size="xs"
							url={message.profiles?.avatar_url}
						/>
						<div
							className={`max-w-[85%] rounded-2xl px-3 py-1.5 md:max-w-[70%] md:px-4 md:py-2 ${
								message.user_id === userId
									? 'rounded-br-none bg-primary-600 text-white'
									: 'rounded-bl-none bg-primary-100 text-primary-900'
							}`}
						>
							<div className="mb-0.5 font-bold text-[9px] uppercase tracking-wider opacity-75 md:text-[10px]">
								{message.profiles?.display_name ||
									message.profiles?.username}
							</div>
							<p className="text-sm">{message.content}</p>
						</div>
					</div>
				))}

				<div ref={messagesEndRef} />
			</div>

			<form
				className="flex gap-2 border-primary-100 border-t p-3 md:p-4"
				onSubmit={sendMessage}
			>
				<input
					className="w-full rounded-md border border-gray-300 bg-transparent px-2 py-1.5 text-sm md:py-2 md:text-base"
					id="chat-message"
					name="content"
					onChange={(e) => setContent(e.target.value)}
					placeholder="Message..."
					type="text"
					value={content}
				/>
				<button
					className="flex items-center gap-2 rounded-md bg-blue-600 px-3 py-2 font-medium text-white hover:opacity-90 md:px-4"
					type="submit"
				>
					<Send className="md:h-[18px] md:w-[18px]" size={16} />
					<span className="hidden md:inline">Send</span>
				</button>
			</form>
		</div>
	)
}
