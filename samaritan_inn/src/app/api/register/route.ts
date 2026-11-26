import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { findOrCreateSalesforceContactId } from '@/lib/salesforce';

export async function POST(req: Request) {
  try {
    const { name, email, password } = await req.json();
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!name || !normalizedEmail || !password) {
      return NextResponse.json(
        { message: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      return NextResponse.json(
        { message: 'User already exists with this email' },
        { status: 409 }
      );
    }

    let salesforceContactId: string;
    try {
      salesforceContactId = await findOrCreateSalesforceContactId(name, normalizedEmail);
    } catch (error) {
      console.error('Salesforce Contact lookup during registration failed:', error);
      return NextResponse.json(
        {
          message: error instanceof Error
            ? error.message
            : 'Could not link this account to a Salesforce Contact.',
        },
        { status: 502 },
      );
    }

    // Hash the password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create new user
    const user = await prisma.user.create({
      data: {
        name,
        email: normalizedEmail,
        salesforceContactId,
        password: hashedPassword,
        role: 'resident', // Default role
      },
    });

    // Don't return the password in the response
    const { password: _password, ...userWithoutPassword } = user; // eslint-disable-line @typescript-eslint/no-unused-vars

    return NextResponse.json(
      {
        message: 'User registered successfully',
        user: userWithoutPassword,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Registration error:', error);
    return NextResponse.json(
      { message: 'Something went wrong', error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
