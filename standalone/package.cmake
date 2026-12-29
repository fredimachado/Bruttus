# Bruttus Live is the standalone player of the Soundor fork, pinned here.
cmake_minimum_required(VERSION 3.25)
file(REAL_PATH "${CMAKE_CURRENT_LIST_DIR}/.." root)
set(PLAYER_BUNDLE "${root}/.soundor/dist/vst3/Bruttus.vst3")
if(NOT IS_DIRECTORY "${PLAYER_BUNDLE}")
  message(FATAL_ERROR "Build the release VST3 first with npm run build:vst3")
endif()

set(revision "ceec0f83c414ced98972320dc311724146f0a17d")
set(archive "${root}/work/soundor-${revision}.tar.gz")
file(MAKE_DIRECTORY "${root}/work")
file(DOWNLOAD "https://codeload.github.com/fredimachado/soundor/tar.gz/${revision}"
  "${archive}" TLS_VERIFY ON
  EXPECTED_HASH SHA256=a8a3c8281a3e13356ee3da291ef3654bf1449194f91eba064a4abac746805b72)
set(source "soundor-${revision}/hosts/vst3-host")
file(ARCHIVE_EXTRACT INPUT "${archive}" DESTINATION "${root}/work" PATTERNS "${source}/*")

set(PLAYER_NAME "Bruttus Live")
set(PLAYER_TOOLBAR ON)
set(PLAYER_FRAMES 128)
string(SUBSTRING "${revision}" 0 12 short_revision)
set(PLAYER_BUILD "${root}/work/player-${short_revision}")
set(PLAYER_OUT "${PLAYER_BUILD}/packages")
if(CMAKE_HOST_WIN32)
  set(PLAYER_ICON "${root}/assets/bruttus.ico")
  set(guide "Quick start.txt")
elseif(CMAKE_HOST_APPLE)
  set(PLAYER_ICON "${root}/assets/bruttus.icns")
  set(guide "Quick start macOS.txt")
else()
  set(guide "Quick start Linux.txt")
endif()

# The packager builds the host, stages its licenses and checks the bundled
# plugin without opening a device. It leaves the checked app in ${folder}.
include("${root}/work/${source}/cmake/Standalone.cmake")
set(stage "${root}/staging/Bruttus")
if(NOT IS_DIRECTORY "${folder}")
  message(FATAL_ERROR "Soundor did not produce a standalone app")
endif()
file(REMOVE_RECURSE "${stage}")
file(MAKE_DIRECTORY "${stage}")
if(CMAKE_HOST_APPLE)
  file(COPY "${folder}" DESTINATION "${stage}")
else()
  file(COPY "${folder}/" DESTINATION "${stage}")
  if(CMAKE_HOST_WIN32)
    execute_process(COMMAND "${stage}/Bruttus Live.exe" --check
      WORKING_DIRECTORY "${stage}" TIMEOUT 30 COMMAND_ERROR_IS_FATAL ANY)
  else()
    file(COPY "${root}/assets/bruttus.png" DESTINATION "${stage}")
  endif()
endif()
file(COPY_FILE "${root}/standalone/${guide}" "${stage}/Quick start.txt")
if(CMAKE_HOST_WIN32)
  # The player has Steinberg's ASIO SDK in it here, used under its GPLv3 option.
  file(COPY_FILE "${root}/standalone/GPL-3.0.txt" "${stage}/LICENSE.txt")
else()
  file(COPY_FILE "${root}/LICENSE" "${stage}/LICENSE.txt")
endif()
file(WRITE "${stage}/Source.txt"
  "Bruttus: https://github.com/fredimachado/Bruttus\n"
  "Soundor player and dependency build scripts: https://github.com/fredimachado/soundor/tree/${revision}/hosts/vst3-host\n")
