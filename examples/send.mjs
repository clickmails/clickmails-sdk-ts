// CLICKMAILS_API_KEY=cm_test_... node examples/send.mjs
import { Clickmails } from '@clickmails/sdk'

const clickmails = new Clickmails()
const email = await clickmails.emails.send({
    from: 'hello@mail.example.com',
    to: ['user@example.com'],
    subject: 'Welcome aboard',
    html: '<p>Thanks for signing up.</p>',
})
console.log(email.id, email.status)
