cmake_minimum_required(VERSION 3.22.1)
project(QuestXHR LANGUAGES CXX)

add_subdirectory(native/game)
include(CTest)
if(BUILD_TESTING)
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
