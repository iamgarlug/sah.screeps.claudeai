# Claude & Screeps

The repository containing an exploration of interaction with the Claude AI within the context of building a "bot" for the game (Screeps)[https://screeps.com].

## Purpose

The primary purpose of this repository is to explore the interaction with and output of Claude AI (web chat).

## Goals

As I go through the interaction I will be looking to:

- develop experience using Claude AI
- experiment with the "relationship" between an AI and a human
- gauge the "thought" process of Claude AI
- compare the individual chat thoughts of Claude AI versus the overall "strategic" thoughts
- analyze the quality of Claude AI generated code

## Context

I decided to use the MMO (Massively Multi-Player Online) game [Screeps](https://www.screeps.com).

"Screeps means "scripting creeps." You use real JavaScript to script behavior of your units, or creeps. The Screeps franchise consists of two games: World and Arena."\
\- (Screeps.com)[https://screeps.com]

I totally chose Screeps for the tongue-in-cheek perverse humor of using an AI to develop an AI.

"It's turtles all the way down."\
\- Bertrand Russell

## General AI Direction

I initially instructed Claude AI to treat me as a junior developer. I hoped intentionally turning the normal relationship between a human user and an AI on it's head would accomplish several goals.

- I have in-depth experience mentoring developers so I instinctually understand the subtleties of what and how code is planned for and provided to developers.
- This will test the "memory" and strategic thinking of Claude AI. Not only are the individual mentoring sessions important, but a senior developer must be thinking of the entire goal of mentorship. What does the junior need to learn? What does the entire mentoring process look like from start to finish?
- I endevored to not write any code, but implement it exactly as presented.

## Claude AI vs Claude Code

Since a major goal is to experience the relational interaction I felt the chat medium to be a superior choice. Use of an agentic tool is contrary to this goal as an agent should be empowered to accomplish more complex, involved tasks autonomously.

Additionally, I am planning on using Claude Code for an actual implementation of a Screeps bot in Typescript which I will not be publically sharing. The game is a competition after all.

## Chat Interaction

All question and answers are in the claude directory. They follow the format of:

| Interaction     | File Name |
| :-------------- | :-------- |
| My Question     | 0001.md   |
| Claude's Answer | 0001a.md  |

## AI Interaction

Claude AI excelled at having the "voice" of a senior developer mentor. It clearly explained what each "phase" intended to accomplish. It provided code in bite sized amounts that were easy to hand input (masochistically, I decided to _not_ cut and paste). After the code presentation Claude would often call out sections of logic or code that could be potential stumbling blocks for junior developers.

Claude also filled the role of a coach. It was very supportive. When I called out bugs in it's code it always responded with an "That's an excellent find!". Once it even mentioned that my behavior/questioning was exactly the type of behavior that showed growth towards mid level!

Yet, I started to sense the lack of overall vision from Claude. Claude started out with a clear number of phases, but they just kept coming. I concluded this is due to:

- My lack of experience establishing a clear context up front for Claude. This is actually concerning as it shows the human user must have a certain amount of knowledge to be able to direct the AI. Therefore the human user must be a senior level developer.
- I assume most AIs are geared towards being helpful, and lack/fail at being passive when it comes to directing interaction. I'm the human after all. If I simply obeyed I would be the AI/robot.

## Code Quality

The code presented by Claude was basically a clone of every other Screeps tutorial available on the Internet. This was one of my concerns going into this. LLM probablistic completion is dependent on its trained and available subject matter. Since the majority of people develop Screeps bots similar to the official site's tutorial the logical assumption is that is the right way or, at least, the way I want.

Yet, using a cloned approach is based on a tutorial and is a good approach when mentoring a junior developer so I continued.

## Wrapping Up Version 1

After Phase 6, I started to feel like the interaction would never reach a conclusion. Claude happily continued each phase as a minor continuation and expansion on the previous. So I asked Claude what we needed to do to reach a deployable version 1.

This is where things get interesting. Claude AI immediately "acted" like a human to me. I always color Claude's actions as mimicking the highest probably behavior. It felt like Claude got a bad case of "short timer syndrome". It suggested two more phases. An emergency "bootstrap" recovery feature and a unnecessary feature enhancement.

The recovery feature surprised me as it was not in the original plan. It came out of right field. However, I actually felt it was an excellent improvement so I continued. However, Claude's recommended code was to reuse the existing logic. This caused a pretty severe defect where the recovery would not work.

When I pointed the defect out to Claude its solution was to put an additional control block in the standard behavior to check for the recovery condition. This is a bad pattern as the recovery condition must now be constantly checked when the recovery state is actually quite uncommon.

The unnecessary feature enhancement provided no additional benefit to the application and felt like it was a "forced" mentorship. "I still need to teach you this so let's just get through it." Additionally, Claude broke it's own pattern. Previously, it was very good about putting data into the configuration file, but for this last bit it went for a hard coded value.

Both of these situations would have been no-nos if I was reviewing a PR. Sacrificing code quality for the sake of deadlines is sometimes a necessity, but should be avoided. If a short cut is necessary then it _must_ be accompanied by a plan to handle the tech debt.

This gave me the distinct impression of Claude acting like a burnt out developer. Too tired of the project to bother adhering to standards and practices.
