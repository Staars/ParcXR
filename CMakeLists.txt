cmake_minimum_required(VERSION 3.22.1)
project(QuestXHR LANGUAGES CXX)

add_subdirectory(native/game)
include(CTest)
if(BUILD_TESTING)
    find_package(Python3 REQUIRED COMPONENTS Interpreter)
    set(shark_assets "${CMAKE_CURRENT_SOURCE_DIR}/assets/sharks")
    file(GLOB shark_models CONFIGURE_DEPENDS "${shark_assets}/*.glb")
    set(shark_pack "${CMAKE_CURRENT_BINARY_DIR}/sharks.sva")
    add_custom_command(OUTPUT "${shark_pack}"
        COMMAND Python3::Interpreter "${CMAKE_CURRENT_SOURCE_DIR}/tools/bake-sharks.py" "${shark_pack}"
        DEPENDS tools/bake-sharks.py ${shark_models} "${shark_assets}/manifest.json"
                "${shark_assets}/dash.wav" "${shark_assets}/bite.wav" "${shark_assets}/cry.wav"
        VERBATIM)
    add_executable(questxhr_sharks_test tests/sharks.cpp "${shark_pack}")
    target_link_libraries(questxhr_sharks_test PRIVATE questxhr_game)
    add_test(NAME sharks COMMAND questxhr_sharks_test "${shark_pack}")

    add_executable(questxhr_shark_level_test tests/shark_level.cpp)
    target_link_libraries(questxhr_shark_level_test PRIVATE questxhr_game)
    add_test(NAME shark_level COMMAND questxhr_shark_level_test)

    add_executable(questxhr_tests tests/mariencross.cpp)
    target_link_libraries(questxhr_tests PRIVATE questxhr_game)
    add_test(NAME mariencross COMMAND questxhr_tests
        "${CMAKE_CURRENT_SOURCE_DIR}/games/mariencross/quest/assets/mariencross.mcx")

    add_executable(questxhr_recenter_test tests/recenter.cpp)
    target_compile_features(questxhr_recenter_test PRIVATE cxx_std_20)
    target_include_directories(questxhr_recenter_test PRIVATE native/xr)
    add_test(NAME recenter COMMAND questxhr_recenter_test)

    add_executable(questxhr_spider_test tests/spider_defense.cpp)
    target_link_libraries(questxhr_spider_test PRIVATE questxhr_game)
    add_test(NAME spider_defense COMMAND questxhr_spider_test
        "${CMAKE_CURRENT_SOURCE_DIR}/games/fadenwache/quest/assets/fadenwache.fwa")

    add_executable(questxhr_gesture_test tests/gestures.cpp)
    target_include_directories(questxhr_gesture_test PRIVATE native/xr)
    target_link_libraries(questxhr_gesture_test PRIVATE questxhr_game)
    add_test(NAME hand_controls COMMAND questxhr_gesture_test)
endif()
