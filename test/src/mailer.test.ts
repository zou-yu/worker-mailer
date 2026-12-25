import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { WorkerMailer } from '../../src/mailer'
import { connect } from 'cloudflare:sockets'

vi.mock('cloudflare:sockets', () => ({
  connect: vi.fn(),
}))

describe('WorkerMailer', () => {
  let mockSocket: any
  let mockReader: any
  let mockWriter: any

  beforeEach(() => {
    // Reset mocks
    vi.clearAllMocks()

    // Setup mock socket and reader/writer
    mockReader = {
      read: vi.fn(),
      releaseLock: vi.fn(),
    }
    mockWriter = {
      write: vi.fn(),
      releaseLock: vi.fn(),
    }
    mockSocket = {
      readable: { getReader: () => mockReader },
      writable: { getWriter: () => mockWriter },
      opened: Promise.resolve(),
      close: vi.fn(),
      startTls: vi.fn().mockReturnValue({
        readable: { getReader: () => mockReader },
        writable: { getWriter: () => mockWriter },
      }),
    }

    // Setup connect mock
    ;(connect as any).mockReturnValue(mockSocket)
  })

  describe('connection', () => {
    it('should connect to SMTP server successfully', async () => {
      // Mock successful connection sequence
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 AUTH=PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain', 'login'],
      })

      expect(connect).toHaveBeenCalledWith(
        {
          hostname: 'smtp.example.com',
          port: 587,
        },
        expect.any(Object),
      )
      expect(mailer).toBeInstanceOf(WorkerMailer)
    })

    it('should connect to SMTP server successfully with STARTTLS', async () => {
      // Mock successful connection sequence with STARTTLS
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-STARTTLS\r\n250-AUTH PLAIN LOGIN\r\n250 AUTH=PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 Ready to start TLS\r\n'),
        })
        // After STARTTLS, server expects another EHLO
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 AUTH=PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain', 'login'],
      })

      expect(connect).toHaveBeenCalledWith(
        {
          hostname: 'smtp.example.com',
          port: 587,
        },
        {
          secureTransport: 'starttls',
          allowHalfOpen: false,
        },
      )
      expect(mailer).toBeInstanceOf(WorkerMailer)
    })

    it('should connect to SMTP server successfully without STARTTLS when secure', async () => {
      // Mock successful connection sequence without STARTTLS
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 AUTH=PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 465,
        secure: true,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain', 'login'],
      })

      expect(connect).toHaveBeenCalledWith(
        {
          hostname: 'smtp.example.com',
          port: 465,
        },
        {
          secureTransport: 'on',
          allowHalfOpen: false,
        },
      )
      expect(mailer).toBeInstanceOf(WorkerMailer)
    })

    it('should throw error on connection timeout', async () => {
      mockSocket.opened = new Promise(() => {}) // Never resolves

      await expect(
        WorkerMailer.connect({
          host: 'smtp.example.com',
          port: 587,
          socketTimeoutMs: 100,
        }),
      ).rejects.toThrow('Socket timeout!')
    })
  })

  describe('server capabilities', () => {
    it('should parse server capabilities correctly', async () => {
      // Mock server response with various capabilities
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-STARTTLS\r\n250-AUTH PLAIN LOGIN CRAM-MD5\r\n250 HELP\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 Ready to start TLS\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 HELP\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain'],
      })

      expect(mailer).toBeInstanceOf(WorkerMailer)
      // Verify that STARTTLS was initiated due to server capability
      expect(mockSocket.startTls).toHaveBeenCalled()
    })

    it('should handle server without STARTTLS capability', async () => {
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 HELP\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain'],
      })

      expect(mailer).toBeInstanceOf(WorkerMailer)
      // Verify that STARTTLS was not attempted
      expect(mockSocket.startTls).not.toHaveBeenCalled()
    })
  })

  describe('authentication', () => {
    it('should authenticate with PLAIN auth', async () => {
      // Mock successful connection and auth sequence
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 AUTH=PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })

      await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain'],
      })

      // Verify AUTH PLAIN command was sent
      expect(mockWriter.write).toHaveBeenCalledWith(
        expect.any(Uint8Array), // Contains base64 encoded credentials
      )
    })

    it('should throw error on auth failure', async () => {
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 AUTH=PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('535 Authentication failed\r\n'),
        })

      await expect(
        WorkerMailer.connect({
          host: 'smtp.example.com',
          port: 587,
          credentials: {
            username: 'test@example.com',
            password: 'wrong',
          },
          authType: ['plain'],
        }),
      ).rejects.toThrow('Failed to plain authentication')
    })

    it('should UTF-8 encode non-Latin1 credentials', async () => {
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250 AUTH PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })

      await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: { username: 'потребител', password: 'парола🔑' },
        authType: ['plain'],
      })

      const expected = Buffer.from('\u0000потребител\u0000парола🔑').toString(
        'base64',
      )
      expect(
        mockWriter.write.mock.calls.map((call: [Uint8Array]) =>
          new TextDecoder().decode(call[0]),
        ),
      ).toContain(`AUTH PLAIN ${expected}\r\n`)
    })
  })

  describe('dsn', () => {
    it('should not send DSN if not supported', async () => {
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 AUTH=PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Sender OK\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Recipient OK\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('354 Start mail input\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Message accepted\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('221 Bye\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain'],
        dsn: {
          RET: {
            HEADERS: true,
            FULL: false,
          },
          NOTIFY: {
            DELAY: true,
            FAILURE: true,
            SUCCESS: false,
          },
        },
      })

      await mailer.send({
        from: 'sender@example.com',
        to: 'recipient@example.com',
        subject: 'Test Email with DSN',
        text: 'Hello World',
        dsnOverride: {
          envelopeId: '1234567890',
          RET: {
            HEADERS: false,
            FULL: true,
          },
          NOTIFY: {
            DELAY: false,
            FAILURE: false,
            SUCCESS: true,
          },
        },
      })

      const normalize = (str: string) => str.replace(/\s+/g, ' ').trim()
      const calls = mockWriter.write.mock.calls.map(([arg]: any[]) =>
        normalize(Buffer.from(arg).toString()),
      )

      expect(
        calls.some((call: string) =>
          call.includes(normalize('MAIL FROM:<sender@example.com>')),
        ),
      ).toBe(true)
      expect(
        calls.some((call: string) =>
          call.includes(normalize('RCPT TO:<recipient@example.com>')),
        ),
      ).toBe(true)
    })

    it('dsnOverride should override dsn', async () => {
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250-AUTH=PLAIN LOGIN\r\n250 DSN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Sender OK\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Recipient OK\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('354 Start mail input\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Message accepted\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('221 Bye\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain'],
        dsn: {
          RET: {
            HEADERS: true,
            FULL: false,
          },
          NOTIFY: {
            DELAY: true,
            FAILURE: true,
            SUCCESS: false,
          },
        },
      })

      await mailer.send({
        from: 'sender@example.com',
        to: 'recipient@example.com',
        subject: 'Test Email with DSN',
        text: 'Hello World',
        dsnOverride: {
          envelopeId: '1234567890',
          RET: {
            HEADERS: false,
            FULL: true,
          },
          NOTIFY: {
            DELAY: false,
            FAILURE: false,
            SUCCESS: true,
          },
        },
      })

      const normalize = (str: string) => str.replace(/\s+/g, ' ').trim()
      const calls = mockWriter.write.mock.calls.map(([arg]: any[]) =>
        normalize(Buffer.from(arg).toString()),
      )

      expect(
        calls.some((call: string) =>
          call.includes(
            normalize(
              'MAIL FROM:<sender@example.com> RET=FULL ENVID=1234567890',
            ),
          ),
        ),
      ).toBe(true)
      expect(
        calls.some((call: string) =>
          call.includes(
            normalize('RCPT TO:<recipient@example.com> NOTIFY=SUCCESS'),
          ),
        ),
      ).toBe(true)
    })

    it('should send email with DSN request', async () => {
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250-AUTH=PLAIN LOGIN\r\n250 DSN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Sender OK\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Recipient OK\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('354 Start mail input\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Message accepted\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('221 Bye\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain'],
        dsn: {
          RET: {
            HEADERS: true,
            FULL: false,
          },
          NOTIFY: {
            DELAY: true,
            FAILURE: true,
            SUCCESS: true,
          },
        },
      })

      await mailer.send({
        from: 'sender@example.com',
        to: 'recipient@example.com',
        subject: 'Test Email with DSN',
        text: 'This is a DSN test email',
        dsnOverride: {
          envelopeId: '1234567890',
        },
      })

      const normalize = (str: string) => str.replace(/\s+/g, ' ').trim()
      const calls = mockWriter.write.mock.calls.map(([arg]: any[]) =>
        normalize(Buffer.from(arg).toString()),
      )

      expect(
        calls.some((call: string) =>
          call.includes(
            normalize(
              'RCPT TO:<recipient@example.com> NOTIFY=SUCCESS,FAILURE,DELAY',
            ),
          ),
        ),
      ).toBe(true)
      expect(
        calls.some((call: string) =>
          call.includes(
            normalize(
              'MAIL FROM:<sender@example.com> RET=HDRS ENVID=1234567890',
            ),
          ),
        ),
      ).toBe(true)
    })

    it.each([
      [undefined, 'MAIL FROM:<sender@example.com>\r\n'],
      ['1234567890', 'MAIL FROM:<sender@example.com> ENVID=1234567890\r\n'],
    ])(
      'should not send stray spaces without RET (envelopeId: %s)',
      async (envelopeId, mailCommand) => {
        for (const reply of [
          '220 smtp.example.com ready\r\n',
          '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 DSN\r\n',
          '235 Authentication successful\r\n',
          '250 Sender OK\r\n',
          '250 Recipient OK\r\n',
          '354 Start mail input\r\n',
          '250 Message accepted\r\n',
          '221 Bye\r\n',
        ]) {
          mockReader.read.mockResolvedValueOnce({
            value: new TextEncoder().encode(reply),
          })
        }

        const mailer = await WorkerMailer.connect({
          host: 'smtp.example.com',
          port: 587,
          credentials: {
            username: 'test@example.com',
            password: 'password',
          },
          authType: ['plain'],
        })

        await mailer.send({
          from: 'sender@example.com',
          to: 'recipient@example.com',
          subject: 'Test Email without RET',
          text: 'Hello World',
          dsnOverride: { envelopeId, NOTIFY: { SUCCESS: true } },
        })

        const calls = mockWriter.write.mock.calls.map(([arg]: any[]) =>
          Buffer.from(arg).toString(),
        )
        expect(calls).toContain(mailCommand)
        expect(calls).toContain(
          'RCPT TO:<recipient@example.com> NOTIFY=SUCCESS\r\n',
        )
      },
    )
  })

  describe('email sending', () => {
    it('should send email successfully', async () => {
      // Mock successful connection, auth and send sequence
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 AUTH=PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Sender OK\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Recipient OK\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('354 Start mail input\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Message accepted\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('221 Bye\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain'],
      })

      await mailer.send({
        from: 'sender@example.com',
        to: 'recipient@example.com',
        subject: 'Test Email',
        text: 'Hello World',
      })

      // Verify email commands were sent
      expect(mockWriter.write).toHaveBeenCalledWith(expect.any(Uint8Array)) // MAIL FROM
      expect(mockWriter.write).toHaveBeenCalledWith(expect.any(Uint8Array)) // RCPT TO
      expect(mockWriter.write).toHaveBeenCalledWith(expect.any(Uint8Array)) // DATA
      expect(mockWriter.write).toHaveBeenCalledWith(expect.any(Uint8Array)) // Email content
    })

    it('should handle recipient rejection', async () => {
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 AUTH=PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 Sender OK\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('550 Recipient rejected\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain'],
      })

      const sendPromise = mailer.send({
        from: 'sender@example.com',
        to: 'invalid@example.com',
        subject: 'Test Email',
        text: 'Hello World',
      })

      await expect(sendPromise).rejects.toThrow('Invalid RCPT TO')
    })
  })

  describe('server responses', () => {
    it('should fail instead of spinning when the server closes the connection', async () => {
      mockReader.read.mockResolvedValue({ value: undefined, done: true })

      await expect(
        WorkerMailer.connect({ host: 'smtp.example.com', port: 587 }),
      ).rejects.toThrow('SMTP connection closed by server')
      expect(mockReader.read).toHaveBeenCalledTimes(1)
    })

    it('should use responseTimeoutMs for server responses', async () => {
      mockReader.read.mockReturnValue(new Promise(() => {})) // Never resolves

      await expect(
        WorkerMailer.connect({
          host: 'smtp.example.com',
          port: 587,
          socketTimeoutMs: 60_000,
          responseTimeoutMs: 50,
        }),
      ).rejects.toThrow('Timeout while waiting for smtp server response')
    })

    it('should decode multi-byte characters split across chunks', async () => {
      const bytes = new TextEncoder().encode('554 拒绝连接\r\n')
      mockReader.read
        .mockResolvedValueOnce({ value: bytes.subarray(0, 5) }) // splits 拒
        .mockResolvedValueOnce({ value: bytes.subarray(5) })

      await expect(
        WorkerMailer.connect({ host: 'smtp.example.com', port: 587 }),
      ).rejects.toThrow('554 拒绝连接')
    })
  })

  describe('EHLO/HELO hostname', () => {
    const writtenLines = () =>
      mockWriter.write.mock.calls.map((call: [Uint8Array]) =>
        new TextDecoder().decode(call[0]),
      )

    it('should send an address literal by default', async () => {
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 smtp.example.com\r\n'),
        })

      await WorkerMailer.connect({ host: 'smtp.example.com', port: 587 })

      expect(writtenLines()).toContain('EHLO [127.0.0.1]\r\n')
    })

    it('should send name with EHLO and the HELO fallback', async () => {
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('502 Command not implemented\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('250 smtp.example.com\r\n'),
        })

      await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        name: 'mail.example.org',
      })

      expect(writtenLines()).toEqual(
        expect.arrayContaining([
          'EHLO mail.example.org\r\n',
          'HELO mail.example.org\r\n',
        ]),
      )
    })
  })

  describe('close', () => {
    it('should close connection properly', async () => {
      mockReader.read
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('220 smtp.example.com ready\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode(
            '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 AUTH=PLAIN LOGIN\r\n',
          ),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('235 Authentication successful\r\n'),
        })
        .mockResolvedValueOnce({
          value: new TextEncoder().encode('221 Bye\r\n'),
        })

      const mailer = await WorkerMailer.connect({
        host: 'smtp.example.com',
        port: 587,
        credentials: {
          username: 'test@example.com',
          password: 'password',
        },
        authType: ['plain'],
      })

      await mailer.close()

      expect(mockWriter.write).toHaveBeenCalledWith(expect.any(Uint8Array)) // QUIT command
      expect(mockSocket.close).toHaveBeenCalled()
    })
  })
})
