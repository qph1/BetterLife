import asyncio
import logging

from aiogram import Bot, Dispatcher, F
from aiogram.filters import CommandStart, Command
from aiogram.types import Message
from app.handler import router

from config import TOKEN

bot = Bot(token = TOKEN)
dp = Dispatcher() 


@dp.message(CommandStart())
async def cmd_start(message: Message):
    await message.answer("Hello, I'm your bot!")

@dp.message(Command('help'))
async def get_help(message: Message):
    await message.answer('/help')

@dp.message(F.photo)
async def get_photo(message: Message):
    await message.answer_photo(photo=message.photo[-1].file_id, caption='This is your photo')

async def main():
    dp.include_routers(router)
    await dp.start_polling(bot)

if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("Bot stopped manually")
    except Exception as e:
        print(f'Error: {e}')

