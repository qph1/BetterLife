from aiogram import Router, F
from aiogram.filters import CommandStart, Command
from aiogram.types import Message


router = Router()

@router.message(CommandStart())
async def cmd_start(message: Message):
    await message.answer("Hello, I'm your bot!")

@router.message(Command('help'))
async def get_help(message: Message):
    await message.answer('/help')

@router.message(F.photo)
async def get_photo(message: Message):
    await message.answer_photo(photo=message.photo[-1].file_id, caption='This is your photo')